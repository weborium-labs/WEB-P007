import { Router } from 'express';
import passport from '../config/passport.js';
import { authenticate } from '../middlewares/authenticate.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
  exchangeGoogleCode,
  forgotPassword,
  forwardProviderError,
  getAccessToken,
  getSessionDetail,
  googleCallback,
  listSessions,
  login,
  logout,
  logoutAll,
  oauthFailure,
  refreshAccessToken,
  resendOtp,
  resetPassword,
  revokeSession,
  signup,
  signupWithGoogleRole,
  startGoogleAuth,
  verifyOtp,
  verifyResetOtp,
} from '../controllers/auth.controller.js';

import {
  signupSchema,
  verifyOtpSchema,
  resendOtpSchema,
  loginSchema,
  forgotPasswordSchema,
  verifyResetOtpSchema,
  resetPasswordSchema,
  exchangeCodeSchema,
  googleSignupSchema,
  sessionParamsSchema,
} from '../validators/auth.validator.js';

const router: Router = Router();

router.get('/google', startGoogleAuth);
router.get('/google/callback', forwardProviderError);
router.get(
  '/google/callback',
  passport.authenticate('google', {
    scope: ['openid', 'profile', 'email'],
    session: false,
    failureRedirect: '/api/v1/auth/failure',
  }),
  googleCallback,
);
router.get('/failure', oauthFailure);

router.post('/google/signup', validate(googleSignupSchema), signupWithGoogleRole);
router.post('/google/exchange', validate(exchangeCodeSchema), exchangeGoogleCode);

router.post('/signup', validate(signupSchema), signup);
router.post('/verify-otp', validate(verifyOtpSchema), verifyOtp);
router.post('/resend-otp', validate(resendOtpSchema), resendOtp);
router.post('/login', validate(loginSchema), login);

router.post('/forgot-password', validate(forgotPasswordSchema), forgotPassword);
router.post('/verify-reset-otp', validate(verifyResetOtpSchema), verifyResetOtp);
router.post('/reset-password', validate(resetPasswordSchema), resetPassword);

router.post('/refresh', refreshAccessToken);
router.post('/logout', logout);

// Reload: restore the existing access token without regenerating anything.
router.get('/access-token', getAccessToken);

// Session & device management (own sessions only).
router.get('/sessions', authenticate, listSessions);
router.get('/sessions/:sessionId', authenticate, validate(sessionParamsSchema), getSessionDetail);
router.delete('/sessions/:sessionId', authenticate, validate(sessionParamsSchema), revokeSession);
router.post('/logout-all', authenticate, logoutAll);

export default router;
