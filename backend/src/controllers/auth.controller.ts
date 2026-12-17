import type { Request, RequestHandler, Response } from 'express';
import type { Profile } from 'passport-google-oauth20';
import ms from 'ms';

import { env } from '../config/env.js';
import passport from '../config/passport.js';
import { getAuth } from '../middlewares/authenticate.middleware.js';
import { getValidated } from '../middlewares/validate.middleware.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createAuthTokens,
  forgotPassword as forgotPasswordService,
  login as loginService,
  resendOtp as resendOtpService,
  resetPassword as resetPasswordService,
  signup as signupService,
  toPublicUser,
  verifyOtp as verifyOtpService,
  verifyResetOtp as verifyResetOtpService,
} from '../services/auth.service.js';
import { consumeAuthCode, issueAuthCode } from '../services/auth-code.service.js';
import { createGoogleUser, linkGoogleAccount, resolveGoogleLogin } from '../services/google-auth.service.js';
import {
  collectDeviceMeta,
  getOwnedSession,
  listSessions as listSessionsService,
  refreshSessionTokens,
  revokeAllSessions,
  revokeCurrentSession,
  revokeOwnedSession,
  retrieveStoredAccessToken,
  toSafeSession,
} from '../services/session.service.js';
import {
  clearNonceCookie,
  generateOAuthNonce,
  OAUTH_NONCE_COOKIE,
  setNonceCookie,
  signGoogleSignupPending,
  signLinkState,
  signLoginState,
  verifyGoogleSignupPending,
  verifyOAuthState,
  type OAuthState,
} from '../services/oauth-state.service.js';
import type {
  ExchangeCodeInput,
  ForgotPasswordInput,
  GoogleSignupInput,
  LoginInput,
  ResendOtpInput,
  ResetPasswordInput,
  SessionParamsInput,
  SignupInput,
  VerifyOtpInput,
  VerifyResetOtpInput,
} from '../validators/auth.validator.js';

const REFRESH_COOKIE_NAME = 'refreshToken';
const REFRESH_COOKIE_PATH = '/api/v1/auth';

const isProduction = env.NODE_ENV === 'production';

const refreshTokenMaxAge = ms(env.REFRESH_TOKEN_EXPIRES_IN as ms.StringValue);

if (refreshTokenMaxAge === undefined || refreshTokenMaxAge <= 0) {
  throw new Error('Invalid REFRESH_TOKEN_EXPIRES_IN configuration.');
}

const refreshCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax' as const,
  path: REFRESH_COOKIE_PATH,
  maxAge: refreshTokenMaxAge,
};

const clearRefreshCookie = (res: Response): void => {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
  });
};

const BEARER_PREFIX = 'Bearer ';

/** Bearer access token of the request, if any (used to locate the session on logout). */
const bearerAccessToken = (req: Request): string | undefined => {
  const header = req.headers.authorization;

  if (!header?.startsWith(BEARER_PREFIX)) return undefined;

  const token = header.slice(BEARER_PREFIX.length).trim();
  return token.length > 0 ? token : undefined;
};

/* -------------------------------------------------------------------------- */
/*  Google OAuth                                                              */
/* -------------------------------------------------------------------------- */

const GOOGLE_SCOPES = ['openid', 'profile', 'email'] as const;

/** Safe, non-leaking frontend failure reasons for the OAuth redirect flow. */
const FAILURE_REASON_BY_CODE: Readonly<Record<string, string>> = {
  ACCOUNT_EXISTS: 'account_exists',
  GOOGLE_EMAIL_UNVERIFIED: 'email_not_verified',
  ACCOUNT_INACTIVE: 'account_inactive',
  PROFILE_INCOMPLETE: 'profile_incomplete',
  INVALID_ROLE: 'role_required',
  // Account-linking failures (all reported on /profile, never raw).
  EMAIL_MISMATCH: 'link_email_mismatch',
  GOOGLE_ALREADY_LINKED: 'link_google_taken',
  ALREADY_LINKED: 'link_already_linked',
};

/** Safe redirect back to the SPA (never carries tokens — only codes/reasons). */
const redirectToFrontend = (res: Response, path: string, params?: Readonly<Record<string, string>>): void => {
  const frontendUrl = env.FRONTEND_URL.replace(/\/+$/, '');
  const url = new URL(path, `${frontendUrl}/`);

  if (params) {
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
  }

  res.redirect(url.toString());
};

/**
 * Step 1 of the Google flow.
 *
 * `GET /api/v1/auth/google` starts a login/signup — it carries **no role**:
 * a brand-new identity is paused at the callback and picks its role in the
 * SPA (never an implicit default). `GET /api/v1/auth/google?state=<signed>`
 * resumes an authenticated account-linking flow started from the profile.
 * A raw/unsigned state never reaches Google.
 */
export const startGoogleAuth: RequestHandler = (req, res, next) => {
  try {
    const rawState = req.query.state;
    let state: string;

    if (typeof rawState === 'string' && rawState.length > 0) {
      verifyOAuthState(rawState, req.cookies?.[OAUTH_NONCE_COOKIE]);
      state = rawState;
    } else {
      const nonce = generateOAuthNonce();
      setNonceCookie(res, nonce);
      state = signLoginState(nonce);
    }

    return passport.authenticate('google', {
      scope: [...GOOGLE_SCOPES],
      session: false,
      state,
    })(req, res, next);
  } catch (error) {
    // An invalid pre-signed state during a browser navigation gets a
    // friendly redirect instead of a raw JSON body. The login flow never
    // sends a `state` param, so a presented-but-invalid state is always a
    // linking attempt -> back to /profile.
    if (error instanceof ApiError) {
      clearNonceCookie(res);

      if (typeof req.query.state === 'string' && req.query.state) {
        return redirectToFrontend(res, '/profile', {
          link_error: 'invalid_state',
        });
      }

      return redirectToFrontend(res, '/auth/failure', {
        reason: 'invalid_state',
      });
    }

    return next(error);
  }
};

/**
 * Passport-level OAuth failures (user denied consent, provider error) land
 * here and are translated to a safe frontend reason.
 *
 * Google echoes the signed `state` back on error redirects, so a verifiable
 * link-mode state sends the user (still signed in) back to /profile instead
 * of the login-failure page.
 */
export const oauthFailure: RequestHandler = (req, res) => {
  const error = typeof req.query.error === 'string' ? req.query.error : '';
  const reason = error === 'access_denied' ? 'access_denied' : 'oauth_failed';

  let isLinkFlow = false;

  try {
    const state = verifyOAuthState(req.query.state, req.cookies?.[OAUTH_NONCE_COOKIE]);
    isLinkFlow = state.mode === 'link';
  } catch {
    // No verifiable state -> treat as a login-flow failure.
  }

  clearNonceCookie(res);

  if (isLinkFlow) {
    return redirectToFrontend(res, '/profile', { link_error: reason });
  }

  return redirectToFrontend(res, '/auth/failure', { reason });
};

/**
 * Handles provider-reported errors (`?error=...`) *before* Passport so the
 * signed `state` is not lost in a failureRedirect hop — without it, a denied
 * consent during linking could not find its way back to /profile.
 */
export const forwardProviderError: RequestHandler = (req, res, next) => {
  const error = req.query.error;

  if (typeof error === 'string' && error.length > 0) {
    return oauthFailure(req, res, next);
  }

  return next();
};

/**
 * Step 2 of the Google flow.
 *
 * Verifies the signed state + nonce binding, resolves the identity, then:
 *  - existing account  → redirects with a **single-use code** (never a token);
 *  - brand-new account → does *not* create anything; redirects to the role
 *    chooser with a short-lived `pending` token so the user picks their own
 *    role instead of receiving a default.
 */
export const googleCallback: RequestHandler = async (req, res, next) => {
  // Link failures return to /profile (the user stays signed in); login
  // failures land on the dedicated failure page.
  let flowMode: 'login' | 'link' = 'login';

  const fail = (reason: string): void => {
    clearNonceCookie(res);

    if (flowMode === 'link') {
      return redirectToFrontend(res, '/profile', {
        link_error: reason,
      });
    }

    return redirectToFrontend(res, '/auth/failure', { reason });
  };

  try {
    const profile = req.user as Profile | undefined;

    if (!profile) {
      return fail('oauth_failed');
    }

    let state: OAuthState;

    try {
      state = verifyOAuthState(req.query.state, req.cookies?.[OAUTH_NONCE_COOKIE]);
    } catch {
      return fail('invalid_state');
    }

    // The nonce is single-use: consumed as soon as the state verifies.
    clearNonceCookie(res);
    flowMode = state.mode;

    if (state.mode === 'link') {
      // Explicit account linking: attach this Google identity to the
      // account that initiated the flow (email match enforced inside
      // the service), then return to the profile page with a safe
      // status flag — never a token. 
      await linkGoogleAccount(state.userId, profile);

      return redirectToFrontend(res, '/profile', { link: 'success' });
    }

    const resolution = await resolveGoogleLogin(profile);

    if (resolution.kind === 'new') {
      // Google proved the identity, but nobody chose a role yet.
      // Hand the SPA a signed, short-lived pending token and stop.
      const pending = signGoogleSignupPending(resolution.profile);

      return redirectToFrontend(res, '/auth/google/role', { pending });
    }

    const code = await issueAuthCode(resolution.user.id);

    return redirectToFrontend(res, '/verify-token', { code });
  } catch (error) {
    if (error instanceof ApiError) {
      const failureCode =
        typeof error.errors[0] === 'object' && error.errors[0] !== null && 'code' in error.errors[0]
          ? String((error.errors[0] as { code?: unknown }).code ?? '')
          : '';

      return fail(FAILURE_REASON_BY_CODE[failureCode] ?? 'oauth_failed');
    }

    return next(error);
  }
};

/**
 * Step 2b of the Google flow — role selection for a brand-new identity.
 *
 * `POST /auth/google/signup { pending, role }` verifies the pending token the
 * callback issued, creates the account with the role the user just chose, and
 * returns a single-use code for the normal exchange step. The role is checked
 * twice (Zod enum in the validator, `getGoogleSignupRole` in the service), and
 * the identity comes only from the signed token — never from the client body.
 */
export const signupWithGoogleRole: RequestHandler = asyncHandler(async (req, res) => {
  const { pending, role } = getValidated<GoogleSignupInput>(req, 'body');

  const profile = verifyGoogleSignupPending(pending);
  const user = await createGoogleUser(profile, role);
  const code = await issueAuthCode(user.id);

  return res.status(201).json(new ApiResponse(201, { code }, 'Account created. Continue to finish signing in.'));
});

/**
 * Step 3 of the Google flow.
 *
 * `POST /auth/google/exchange { code }` redeems the single-use code and
 * establishes the session (refresh cookie + access token + safe user).
 */
export const exchangeGoogleCode: RequestHandler = asyncHandler(async (req, res) => {
  const { code } = getValidated<ExchangeCodeInput>(req, 'body');

  const user = await consumeAuthCode(code);

  const { accessToken, refreshToken } = await createAuthTokens(user, collectDeviceMeta(req));

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions);

  return res
    .status(200)
    .json(new ApiResponse(200, { accessToken, user: toPublicUser(user) }, 'Signed in successfully.'));
});

export const refreshAccessToken: RequestHandler = async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

    if (!refreshToken || typeof refreshToken !== 'string') {
      throw new ApiError(401, 'Refresh token is missing.');
    }

    const { accessToken, refreshToken: newRefreshToken, user } = await refreshSessionTokens(refreshToken);

    // Rotation succeeded. On the concurrency-grace path `newRefreshToken`
    // is null: the browser already holds the newest rotation, so the cookie
    // must be left untouched.
    if (newRefreshToken) {
      res.cookie(REFRESH_COOKIE_NAME, newRefreshToken, refreshCookieOptions);
    }

    return res
      .status(200)
      .json(new ApiResponse(200, { accessToken, user: toPublicUser(user) }, 'Access token refreshed successfully.'));
  } catch (error) {
    clearRefreshCookie(res);
    return next(error);
  }
};

/**
 * `GET /auth/access-token` — application reload restores the *existing*
 * access token of the session behind the refresh cookie. No token is minted,
 * no refresh token is rotated, no session is created.
 *
 * A `TOKEN_EXPIRED` failure means "the session is fine but there is no
 * usable stored access token" — the cookie is kept so the client can call
 * `POST /auth/refresh`. Any other failure invalidates the credential and
 * clears the cookie.
 */
export const getAccessToken: RequestHandler = async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

    if (!refreshToken || typeof refreshToken !== 'string') {
      throw new ApiError(401, 'Refresh token is missing.');
    }

    const { accessToken, user } = await retrieveStoredAccessToken(refreshToken);

    return res
      .status(200)
      .json(new ApiResponse(200, { accessToken, user: toPublicUser(user) }, 'Access token restored.'));
  } catch (error) {
    const tokenUnavailable =
      error instanceof ApiError &&
      error.errors.some(
        (entry) =>
          typeof entry === 'object' &&
          entry !== null &&
          (entry as { code?: unknown }).code === 'TOKEN_EXPIRED',
      );

    if (!tokenUnavailable) {
      clearRefreshCookie(res);
    }

    return next(error);
  }
};

/**
 * Logout of the *current* device only. Unauthenticated by contract: an
 * absent/invalid credential still clears the cookie and returns 200, and
 * other device sessions are never touched.
 */
export const logout: RequestHandler = async (req, res, next) => {
  try {
    const cookie = req.cookies?.[REFRESH_COOKIE_NAME];

    await revokeCurrentSession(
      typeof cookie === 'string' ? cookie : undefined,
      bearerAccessToken(req),
    );

    clearRefreshCookie(res);

    return res.status(200).json(new ApiResponse(200, null, 'Logged out successfully.'));
  } catch (error) {
    return next(error);
  }
};

/**
 * `POST /auth/logout-all` — bumps `User.tokenVersion` and revokes every
 * live session atomically, so all outstanding access *and* refresh tokens
 * (every device) stop working immediately.
 */
export const logoutAll: RequestHandler = asyncHandler(async (req, res) => {
  const { userId } = getAuth(req);

  await revokeAllSessions(userId);

  clearRefreshCookie(res);

  return res.status(200).json(new ApiResponse(200, null, 'Logged out from all devices.'));
});

/* -------------------------------------------------------------------------- */
/*  Session management (own sessions only, safe fields only)                   */
/* -------------------------------------------------------------------------- */

export const listSessions: RequestHandler = asyncHandler(async (req, res) => {
  const { userId, sessionId } = getAuth(req);

  const sessions = await listSessionsService(userId, sessionId);

  return res.status(200).json(new ApiResponse(200, { sessions }, 'Active sessions fetched successfully.'));
});

export const getSessionDetail: RequestHandler = asyncHandler(async (req, res) => {
  const { sessionId } = getValidated<SessionParamsInput>(req, 'params');
  const auth = getAuth(req);

  // Ownership is enforced inside the query: another user's session ID is
  // indistinguishable from a nonexistent one (404).
  const session = await getOwnedSession(auth.userId, sessionId);

  if (!session || session.revokedAt) {
    throw new ApiError(404, 'Session not found.');
  }

  return res
    .status(200)
    .json(new ApiResponse(200, { session: toSafeSession(session, auth.sessionId) }, 'Session fetched successfully.'));
});

export const revokeSession: RequestHandler = asyncHandler(async (req, res) => {
  const { sessionId } = getValidated<SessionParamsInput>(req, 'params');
  const auth = getAuth(req);

  const result = await revokeOwnedSession(auth.userId, sessionId);

  if (!result) {
    throw new ApiError(404, 'Session not found.');
  }

  const wasCurrent = sessionId === auth.sessionId;

  // Revoking this device ends this browser's session: drop its cookie too.
  if (wasCurrent) {
    clearRefreshCookie(res);
  }

  return res
    .status(200)
    .json(new ApiResponse(200, { revoked: true, wasCurrent }, 'Session logged out successfully.'));
});

// email login ///
export const signup: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<SignupInput>(req, 'body');
  const data = await signupService(input);

  return res
    .status(201)
    .json(new ApiResponse(201, data, 'Registration successful. Please verify the OTP sent to your email.'));
});

export const verifyOtp: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<VerifyOtpInput>(req, 'body');
  const { user, accessToken, refreshToken } = await verifyOtpService(input, collectDeviceMeta(req));

  // Establish the session in the same step the frontend verifies its email,
  // so the store never ends up "authenticated" without a token.
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions);

  return res
    .status(200)
    .json(new ApiResponse(200, { user, accessToken }, 'Email verified successfully. Please log in to continue.'));
});

export const resendOtp: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<ResendOtpInput>(req, 'body');
  const data = await resendOtpService(input);

  return res.status(200).json(new ApiResponse(200, data, 'A new OTP has been sent to your email.'));
});

export const login: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<LoginInput>(req, 'body');
  const { user, accessToken, refreshToken } = await loginService(input, collectDeviceMeta(req));

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions);

  return res.status(200).json(new ApiResponse(200, { user, accessToken }, 'Logged in successfully.'));
});

// In auth.controller.ts
export const forgotPassword: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<ForgotPasswordInput>(req, 'body');
  const data = await forgotPasswordService(input);

  return res.status(200).json(new ApiResponse(200, data, 'If an account exists, a password reset OTP has been sent.'));
});

export const verifyResetOtp: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<VerifyResetOtpInput>(req, 'body');
  const data = await verifyResetOtpService(input);
  return res.status(200).json(new ApiResponse(200, data, 'OTP verified successfully.'));
});

export const resetPassword: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<ResetPasswordInput>(req, 'body');
  const data = await resetPasswordService(input);
  return res.status(200).json(new ApiResponse(200, data, 'Password reset successfully. Please log in.'));
});
