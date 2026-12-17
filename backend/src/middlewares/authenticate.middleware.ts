import type { Request, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';

import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import type { AuthContext } from '../types/express.js';
import { ApiError } from '../utils/ApiError.js';

const BEARER_PREFIX = 'Bearer ';

export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;

  if (!header?.startsWith(BEARER_PREFIX)) {
    throw new ApiError(401, 'Authentication required.');
  }

  const token = header.slice(BEARER_PREFIX.length).trim();

  let userId: string;
  // Session-bound tokens carry `sessionId` + `tokenVersion`; tokens minted
  // before session support (and the existing contract tests) carry neither
  // and keep the original validation path.
  let sessionId: string | null = null;
  let tokenVersion: number | null = null;

  try {
    const payload = jwt.verify(token, env.ACCESS_TOKEN_SECRET, {
      algorithms: ['HS256'],
    });

    if (typeof payload === 'string' || typeof payload.userId !== 'string') {
      throw new Error('Malformed token payload.');
    }

    userId = payload.userId;

    if ('sessionId' in payload) {
      if (typeof payload.sessionId !== 'string' || typeof payload.tokenVersion !== 'number') {
        throw new Error('Malformed token payload.');
      }

      sessionId = payload.sessionId;
      tokenVersion = payload.tokenVersion;
    }
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      // The `code` lets the frontend trigger POST /auth/refresh.
      throw new ApiError(401, 'Access token expired.', [{ code: 'TOKEN_EXPIRED' }]);
    }

    throw new ApiError(401, 'Invalid access token.');
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, activeStatus: true, batchId: true, tokenVersion: true },
  });

  if (!user) {
    throw new ApiError(401, 'Invalid session.');
  }

  if (!user.activeStatus) {
    throw new ApiError(403, 'Your account has been deactivated. Please contact HR.');
  }

  if (sessionId !== null) {
    // Session-bound token: the session must exist, belong to this user and
    // still be live, and the token must carry the user's current version
    // (bumped by logout-all). A revoked session is never accepted again.
    const session = await prisma.userSession.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true, revokedAt: true },
    });

    if (!session || session.userId !== user.id || session.revokedAt) {
      throw new ApiError(401, 'Session has been logged out.', [{ code: 'SESSION_REVOKED' }]);
    }
  }

  // Version check for both paths: legacy (pre-session) tokens carry no
  // `tokenVersion` claim and are treated as version 0, so they keep
  // working until the user's first logout-all — after that bump they die
  // with everything else instead of outliving it.
  if ((tokenVersion ?? 0) !== user.tokenVersion) {
    throw new ApiError(401, 'Session has been logged out.', [{ code: 'SESSION_REVOKED' }]);
  }

  req.auth = {
    userId: user.id,
    role: user.role,
    batchId: user.batchId,
    sessionId,
  };

  return next();
};

/** Returns the caller set by `authenticate`. Throws 401 if it did not run. */
export const getAuth = (req: Request): AuthContext => {
  if (!req.auth) {
    throw new ApiError(401, 'Authentication required.');
  }

  return req.auth;
};
