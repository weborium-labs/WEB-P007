import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import ms from 'ms';

import { env } from '../config/env.js';
import type { User, UserSession } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { decryptAccessToken, encryptAccessToken } from '../utils/token-encryption.js';
import {
  closeSessionNotificationStreams,
  closeUserNotificationStreams,
} from './notification-stream.service.js';

/**
 * Per-device session lifecycle: creation on every login, reload-time access
 * token retrieval (no regeneration), refresh rotation with reuse detection,
 * and revocation (single session or all sessions).
 *
 * Invariants:
 *  - only the SHA-256 hash of a refresh token is ever persisted;
 *  - the access token is persisted as versioned AES-256-GCM ciphertext so a
 *    reload can return the *same* token instead of minting a new one;
 *  - every write that must not resurrect a logged-out session is a guarded
 *    `updateMany({ ..., revokedAt: null })` (compare-and-swap), never an
 *    unconditional `update`;
 *  - tokens are minted with `sessionId` + `tokenVersion` claims so
 *    `authenticate` can reject revoked/stale sessions on every request.
 */

/** Short window in which a refresh token that was *just* rotated is still accepted. */
const ROTATION_GRACE_MS = 30 * 1000;

const accessTtlMs = ms(env.ACCESS_TOKEN_EXPIRES_IN as ms.StringValue);
const refreshTtlMs = ms(env.REFRESH_TOKEN_EXPIRES_IN as ms.StringValue);

if (accessTtlMs === undefined || accessTtlMs <= 0) {
  throw new Error('Invalid ACCESS_TOKEN_EXPIRES_IN configuration.');
}

if (refreshTtlMs === undefined || refreshTtlMs <= 0) {
  throw new Error('Invalid REFRESH_TOKEN_EXPIRES_IN configuration.');
}

/* -------------------------------------------------------------------------- */
/*  Device metadata (informational only — never an authentication signal)      */
/* -------------------------------------------------------------------------- */

export interface DeviceMeta {
  userAgent: string | null;
  ipAddress: string | null;
}

/** Raw headers captured for session display. The user agent is never trusted. */
export const collectDeviceMeta = (req: Request): DeviceMeta => {
  const userAgent = req.headers['user-agent'];

  return {
    userAgent: typeof userAgent === 'string' && userAgent.length > 0 ? userAgent.slice(0, 512) : null,
    ipAddress: typeof req.ip === 'string' && req.ip.length > 0 ? req.ip : null,
  };
};

interface ParsedDevice {
  browser: string;
  os: string;
  deviceType: 'Desktop' | 'Mobile' | 'Tablet' | 'Unknown';
}

const UNKNOWN_DEVICE: ParsedDevice = {
  browser: 'Unknown browser',
  os: 'Unknown OS',
  deviceType: 'Unknown',
};

/**
 * Tiny built-in user-agent classifier (no dependency).
 *
 * Only coarse, non-identifying labels are derived: browser family,
 * OS family and device category. Detection order matters — Edge/Opera
 * and iOS both masquerade as Chrome/Safari.
 */
export const parseUserAgent = (userAgent: string | null): ParsedDevice => {
  if (!userAgent) return { ...UNKNOWN_DEVICE };

  let browser = 'Unknown browser';

  if (/Edg\//.test(userAgent)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(userAgent)) browser = 'Opera';
  else if (/Firefox\//.test(userAgent)) browser = 'Firefox';
  else if (/SamsungBrowser\//.test(userAgent)) browser = 'Samsung Internet';
  else if (/Chrome\//.test(userAgent)) browser = 'Chrome';
  else if (/Safari\//.test(userAgent)) browser = 'Safari';

  let os = 'Unknown OS';

  if (/iPhone|iPad|iPod/.test(userAgent)) os = 'iOS';
  else if (/Android/.test(userAgent)) os = 'Android';
  else if (/Windows NT/.test(userAgent)) os = 'Windows';
  else if (/Mac OS X|Macintosh/.test(userAgent)) os = 'macOS';
  else if (/Linux/.test(userAgent)) os = 'Linux';

  let deviceType: ParsedDevice['deviceType'] = 'Unknown';

  if (/iPad|Tablet/.test(userAgent)) deviceType = 'Tablet';
  else if (/Mobi|Android.*Mobile|iPhone|iPod|Windows Phone/.test(userAgent)) deviceType = 'Mobile';
  else if (os !== 'Unknown OS') deviceType = 'Desktop';

  return { browser, os, deviceType };
};

/** Friendly label stored at login time, e.g. `macOS · Chrome`. */
const buildDeviceName = (parsed: ParsedDevice): string | null => {
  if (parsed.browser === UNKNOWN_DEVICE.browser || parsed.os === UNKNOWN_DEVICE.os) return null;
  return `${parsed.os} · ${parsed.browser}`;
};

/**
 * Masks an IP for display: the last IPv4 octet / IPv6 group is dropped so
 * the value still distinguishes devices without pinpointing a location.
 */
const maskIp = (ipAddress: string | null): string | null => {
  if (!ipAddress) return null;

  const normalized = ipAddress.replace(/^::ffff:/i, '');

  // IPv4 (dotted quad).
  const ipv4 = normalized.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) return `${ipv4[1]}.${ipv4[2]}.${ipv4[3]}.x`;

  // IPv6: keep the first two groups.
  if (/^[0-9a-f:]+$/i.test(normalized) && normalized.includes(':')) {
    const groups = normalized.split(':').filter(Boolean);
    if (groups.length >= 2) return `${groups[0]}:${groups[1]}::x`;
    return '::x';
  }

  return null;
};

/* -------------------------------------------------------------------------- */
/*  Token minting + hashing                                                   */
/* -------------------------------------------------------------------------- */

const accessTokenSecret = env.ACCESS_TOKEN_SECRET;
const refreshTokenSecret = env.REFRESH_TOKEN_SECRET;

/** SHA-256 of the refresh token — the only form ever persisted. */
const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

/** Length-safe constant-time comparison of two hex digests. */
const hashesMatch = (a: string, b: string): boolean => {
  const bufferA = Buffer.from(a, 'utf8');
  const bufferB = Buffer.from(b, 'utf8');

  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB);
};

const signAccessToken = (user: User, sessionId: string): string =>
  jwt.sign(
    { userId: user.id, role: user.role, sessionId, tokenVersion: user.tokenVersion },
    accessTokenSecret,
    {
      algorithm: 'HS256',
      expiresIn: env.ACCESS_TOKEN_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    },
  );

/**
 * Every refresh token carries a random `jti` so two tokens minted for the
 * same session are never byte-identical — without it, a rotation inside the
 * same second would reproduce the presented token, leaving the persisted
 * hash unchanged and collapsing rotation/grace/reuse detection.
 */
const signRefreshToken = (user: User, sessionId: string): string =>
  jwt.sign(
    { userId: user.id, sessionId, tokenVersion: user.tokenVersion, jti: randomUUID() },
    refreshTokenSecret,
    {
      algorithm: 'HS256',
      expiresIn: env.REFRESH_TOKEN_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    },
  );

interface SessionClaims {
  userId: string;
  sessionId: string;
  tokenVersion: number;
}

/**
 * Verifies a refresh token and extracts its session claims.
 *
 * Tokens minted before session support (no `sessionId`) are rejected: they
 * cannot be bound to a device, and silently migrating them would defeat
 * logout-all (an old token would survive the tokenVersion bump).
 */
const verifyRefreshClaims = (token: string): SessionClaims => {
  try {
    const payload = jwt.verify(token, refreshTokenSecret, { algorithms: ['HS256'] });

    if (
      typeof payload === 'string' ||
      typeof payload.userId !== 'string' ||
      typeof payload.sessionId !== 'string' ||
      typeof payload.tokenVersion !== 'number'
    ) {
      throw new ApiError(401, 'Invalid or expired refresh token.');
    }

    return { userId: payload.userId, sessionId: payload.sessionId, tokenVersion: payload.tokenVersion };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, 'Invalid or expired refresh token.');
  }
};

/** Extracts session claims from a *verified* access token, or null. */
export const sessionIdFromAccessToken = (token: string): SessionClaims | null => {
  try {
    const payload = jwt.verify(token, accessTokenSecret, { algorithms: ['HS256'] });

    if (
      typeof payload === 'string' ||
      typeof payload.userId !== 'string' ||
      typeof payload.sessionId !== 'string'
    ) {
      return null;
    }

    return {
      userId: payload.userId,
      sessionId: payload.sessionId,
      tokenVersion: typeof payload.tokenVersion === 'number' ? payload.tokenVersion : -1,
    };
  } catch {
    return null;
  }
};

/* -------------------------------------------------------------------------- */
/*  Session creation (every login flow)                                        */
/* -------------------------------------------------------------------------- */

export interface IssuedSession {
  sessionId: string;
  accessToken: string;
  refreshToken: string;
}

/**
 * Persists a brand-new device session and returns the minted tokens.
 * The row is written *before* the caller reports login success, so a session
 * always exists before any credential for it leaves the server.
 */
export const createSession = async (user: User, meta: DeviceMeta): Promise<IssuedSession> => {
  const sessionId = randomUUID();
  const parsed = parseUserAgent(meta.userAgent);

  const accessToken = signAccessToken(user, sessionId);
  const refreshToken = signRefreshToken(user, sessionId);
  const now = new Date();

  await prisma.userSession.create({
    data: {
      id: sessionId,
      userId: user.id,
      refreshTokenHash: hashRefreshToken(refreshToken),
      accessTokenEncrypted: encryptAccessToken(accessToken),
      accessTokenExpiresAt: new Date(now.getTime() + accessTtlMs),
      refreshTokenExpiresAt: new Date(now.getTime() + refreshTtlMs),
      deviceName: buildDeviceName(parsed),
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
      lastActiveAt: now,
    },
  });

  return { sessionId, accessToken, refreshToken };
};

/* -------------------------------------------------------------------------- */
/*  Reload: retrieve the stored access token (never regenerate)                */
/* -------------------------------------------------------------------------- */

/** 401 telling the client "mint a new access token via refresh" (cookie stays). */
const accessTokenUnavailable = (): ApiError =>
  new ApiError(401, 'Access token expired.', [{ code: 'TOKEN_EXPIRED' }]);

export interface RetrievedAccessToken {
  accessToken: string;
  user: User;
}

/**
 * Resolves the refresh cookie to the *existing* encrypted access token of an
 * active session. Used by `GET /auth/access-token` so a page reload restores
 * the session without rotating anything or minting new tokens.
 *
 * Throws:
 *  - plain 401 when the refresh credential/session/user is invalid (the
 *    caller clears the cookie);
 *  - 401 with `code: TOKEN_EXPIRED` when the session is fine but no valid
 *    access token is stored (the caller must NOT clear the cookie — the
 *    client should call `POST /auth/refresh`).
 */
export const retrieveStoredAccessToken = async (refreshToken: string): Promise<RetrievedAccessToken> => {
  const claims = verifyRefreshClaims(refreshToken);

  const session = await prisma.userSession.findUnique({ where: { id: claims.sessionId } });

  if (
    !session ||
    session.userId !== claims.userId ||
    session.revokedAt ||
    session.refreshTokenExpiresAt.getTime() <= Date.now()
  ) {
    throw new ApiError(401, 'Invalid session.');
  }

  const user = await prisma.user.findUnique({ where: { id: claims.userId } });

  if (!user || !user.activeStatus) {
    throw new ApiError(401, 'Invalid session.');
  }

  if (user.tokenVersion !== claims.tokenVersion) {
    throw new ApiError(401, 'Session expired.');
  }

  // The presented refresh token must be the session's *current* credential
  // (or the just-rotated previous one inside the grace window). Without
  // this, a stolen pre-rotation refresh token could keep pulling fresh
  // access tokens from this endpoint even though it can no longer rotate.
  const presentedHash = hashRefreshToken(refreshToken);
  const isCurrentCredential = hashesMatch(presentedHash, session.refreshTokenHash);
  const isRecentPreviousCredential =
    Boolean(session.prevRefreshTokenHash) &&
    hashesMatch(presentedHash, session.prevRefreshTokenHash as string) &&
    Boolean(session.rotatedAt) &&
    Date.now() - (session.rotatedAt as Date).getTime() <= ROTATION_GRACE_MS;

  if (!isCurrentCredential && !isRecentPreviousCredential) {
    throw new ApiError(401, 'Invalid session.');
  }

  if (
    !session.accessTokenEncrypted ||
    !session.accessTokenExpiresAt ||
    session.accessTokenExpiresAt.getTime() <= Date.now()
  ) {
    throw accessTokenUnavailable();
  }

  let accessToken: string;

  try {
    accessToken = decryptAccessToken(session.accessTokenEncrypted);
  } catch {
    // Wrong key / tampered ciphertext: unusable but recoverable through a
    // normal refresh, which stores a fresh token under the current key.
    throw accessTokenUnavailable();
  }

  // Belt and braces: the stored ciphertext must hold a genuinely valid
  // access token still bound to this session and token version.
  try {
    const payload = jwt.verify(accessToken, accessTokenSecret, { algorithms: ['HS256'] });

    if (
      typeof payload === 'string' ||
      payload.sessionId !== claims.sessionId ||
      payload.tokenVersion !== user.tokenVersion
    ) {
      throw accessTokenUnavailable();
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw accessTokenUnavailable();
  }

  // Best-effort activity marker (displayed as "Last active").
  await prisma.userSession.updateMany({
    where: { id: session.id, revokedAt: null },
    data: { lastActiveAt: new Date() },
  });

  return { accessToken, user };
};

/* -------------------------------------------------------------------------- */
/*  Refresh: rotate + reuse detection                                          */
/* -------------------------------------------------------------------------- */

export interface RefreshedTokens {
  accessToken: string;
  /**
   * New refresh token, or `null` on the grace path — the caller must then
   * leave the cookie untouched so the browser keeps the newest rotation.
   */
  refreshToken: string | null;
  user: User;
}

/**
 * Validates the presented refresh token, rotates it (guarded CAS) and issues
 * a fresh access token persisted on the same session.
 *
 * Concurrency model:
 *  - the winner rotates via `updateMany({ id, refreshTokenHash: presented })`;
 *  - a loser whose token was rotated milliseconds ago is served from a 30s
 *    grace window *without* setting a cookie (the shared cookie jar already
 *    holds the newest token);
 *  - a presented token matching neither the current nor the recent-previous
 *    hash is replay/theft → the session is revoked immediately.
 */
export const refreshSessionTokens = async (presentedToken: string): Promise<RefreshedTokens> => {
  const claims = verifyRefreshClaims(presentedToken);

  let session = await prisma.userSession.findUnique({ where: { id: claims.sessionId } });

  if (
    !session ||
    session.userId !== claims.userId ||
    session.revokedAt ||
    session.refreshTokenExpiresAt.getTime() <= Date.now()
  ) {
    throw new ApiError(401, 'Invalid or expired refresh token.');
  }

  const user = await prisma.user.findUnique({ where: { id: claims.userId } });

  if (!user || !user.activeStatus) {
    throw new ApiError(401, 'Invalid or inactive user session.');
  }

  if (user.tokenVersion !== claims.tokenVersion) {
    throw new ApiError(401, 'Invalid or expired refresh token.');
  }

  const presentedHash = hashRefreshToken(presentedToken);
  const now = new Date();

  const accessToken = signAccessToken(user, claims.sessionId);
  const encryptedAccess = encryptAccessToken(accessToken);
  const accessExpiry = new Date(now.getTime() + accessTtlMs);

  const activityPatch = {
    accessTokenEncrypted: encryptedAccess,
    accessTokenExpiresAt: accessExpiry,
    lastActiveAt: now,
  };

  if (hashesMatch(presentedHash, session.refreshTokenHash)) {
    // Mint the replacement once; its hash goes into the CAS so a lost race
    // can never leave a hash pointing at a token nobody received.
    const newRefreshToken = signRefreshToken(user, claims.sessionId);

    const rotated = await prisma.userSession.updateMany({
      where: { id: claims.sessionId, refreshTokenHash: presentedHash, revokedAt: null },
      data: {
        ...activityPatch,
        refreshTokenHash: hashRefreshToken(newRefreshToken),
        prevRefreshTokenHash: presentedHash,
        rotatedAt: now,
      },
    });

    if (rotated.count === 1) {
      return { accessToken, refreshToken: newRefreshToken, user };
    }

    // Lost the race (concurrent rotation or logout): re-read and decide.
    session = (await prisma.userSession.findUnique({ where: { id: claims.sessionId } })) ?? session;
  }

  if (
    session.prevRefreshTokenHash &&
    hashesMatch(presentedHash, session.prevRefreshTokenHash) &&
    session.rotatedAt &&
    now.getTime() - session.rotatedAt.getTime() <= ROTATION_GRACE_MS
  ) {
    // Grace path: serve a fresh access token but never touch the cookie —
    // the browser already received the newest refresh token from the winner.
    const served = await prisma.userSession.updateMany({
      where: {
        id: claims.sessionId,
        refreshTokenHash: session.refreshTokenHash,
        prevRefreshTokenHash: session.prevRefreshTokenHash,
        revokedAt: null,
      },
      data: activityPatch,
    });

    if (served.count === 1) {
      return { accessToken, refreshToken: null, user };
    }

    // The session moved on again (or was revoked) — expired race, not theft.
    throw new ApiError(401, 'Invalid or expired refresh token.');
  }

  // Neither the current nor the recent-previous hash matched: replay or
  // theft. Revoke the whole session so both copies stop working.
  await prisma.userSession.updateMany({
    where: { id: claims.sessionId, revokedAt: null },
    data: { revokedAt: new Date(), accessTokenEncrypted: null, accessTokenExpiresAt: null },
  });

  closeSessionNotificationStreams(claims.userId, claims.sessionId);

  throw new ApiError(401, 'Invalid or expired refresh token.');
};

/* -------------------------------------------------------------------------- */
/*  Revocation                                                                 */
/* -------------------------------------------------------------------------- */

const revokedPatch = {
  revokedAt: new Date(),
  accessTokenEncrypted: null,
  accessTokenExpiresAt: null,
};

/**
 * Revokes the session identified by the refresh cookie (preferred) or by the
 * sessionId embedded in a verified Bearer access token. Returns whether a
 * live session was actually revoked. Invalid/absent credentials are not an
 * error — logout stays idempotent.
 */
export const revokeCurrentSession = async (
  refreshToken: string | undefined,
  accessToken: string | undefined,
): Promise<boolean> => {
  let sessionId: string | null = null;
  let userId: string | null = null;

  if (refreshToken) {
    try {
      const claims = verifyRefreshClaims(refreshToken);
      sessionId = claims.sessionId;
      userId = claims.userId;
    } catch {
      // Legacy/invalid cookie: fall back to the Bearer token below.
    }
  }

  if (!sessionId && accessToken) {
    const claims = sessionIdFromAccessToken(accessToken);
    if (claims) {
      sessionId = claims.sessionId;
      userId = claims.userId;
    }
  }

  if (!sessionId || !userId) return false;

  const result = await prisma.userSession.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: revokedPatch,
  });

  if (result.count > 0) {
    closeSessionNotificationStreams(userId, sessionId);
  }

  return result.count > 0;
};

/**
 * Atomically invalidates every credential the user owns: bumps
 * `tokenVersion` (killing all outstanding JWTs) and revokes every live
 * session in one transaction.
 */
export const revokeAllSessions = async (userId: string): Promise<void> => {
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    }),
    prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: revokedPatch,
    }),
  ]);
  closeUserNotificationStreams(userId);
};

/* -------------------------------------------------------------------------- */
/*  Session management API (safe fields only — never tokens/hashes)            */
/* -------------------------------------------------------------------------- */

export interface SafeSession {
  id: string;
  deviceName: string;
  browser: string;
  os: string;
  deviceType: string;
  ipAddress: string | null;
  createdAt: Date;
  lastActiveAt: Date;
  isCurrent: boolean;
}

/** Maps a session row to the safe public shape (no tokens, hashes or raw UA). */
export const toSafeSession = (session: UserSession, currentSessionId: string | null): SafeSession => {
  const parsed = parseUserAgent(session.userAgent);

  return {
    id: session.id,
    deviceName: session.deviceName ?? (buildDeviceName(parsed) ?? 'Unknown device'),
    browser: parsed.browser,
    os: parsed.os,
    deviceType: parsed.deviceType,
    ipAddress: maskIp(session.ipAddress),
    createdAt: session.createdAt,
    lastActiveAt: session.lastActiveAt,
    isCurrent: session.id === currentSessionId,
  };
};

/** Active sessions of the caller, newest activity first. */
export const listSessions = async (userId: string, currentSessionId: string | null): Promise<SafeSession[]> => {
  const sessions = await prisma.userSession.findMany({
    where: { userId, revokedAt: null },
    orderBy: { lastActiveAt: 'desc' },
  });

  return sessions.map((session) => toSafeSession(session, currentSessionId));
};

/**
 * One session owned by the caller, or null (also null for other users'
 * sessions, so IDs never leak across accounts).
 */
export const getOwnedSession = async (userId: string, sessionId: string): Promise<UserSession | null> => {
  return prisma.userSession.findFirst({ where: { id: sessionId, userId } });
};

export interface RevokedSessionResult {
  session: UserSession;
  wasAlreadyRevoked: boolean;
}

/**
 * Revokes one of the caller's sessions. Ownership is enforced in the query;
 * an already-revoked session is reported as such instead of failing.
 */
export const revokeOwnedSession = async (
  userId: string,
  sessionId: string,
): Promise<RevokedSessionResult | null> => {
  const session = await prisma.userSession.findFirst({ where: { id: sessionId, userId } });

  if (!session) return null;

  if (session.revokedAt) {
    return { session, wasAlreadyRevoked: true };
  }

  const result = await prisma.userSession.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: revokedPatch,
  });

  if (result.count > 0) {
    closeSessionNotificationStreams(userId, sessionId);
  }

  return { session, wasAlreadyRevoked: result.count === 0 };
};
