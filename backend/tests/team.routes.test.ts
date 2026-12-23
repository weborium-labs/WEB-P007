import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

/**
 * Contract tests for the team routes.
 *
 * The regression these pin: `team.controller.getRequester` used to read
 * `req.user`, which is only ever populated by passport on the OAuth callback
 * routes — on team routes it was always `undefined`, so every handler
 * answered 401 even with a perfectly valid access token. The caller identity
 * comes from `req.auth` (set by `authenticate`) instead, the same source the
 * batch controller already uses.
 *
 * The authenticated path resolves the caller from the database, so it lives
 * in the RUN_DB_TESTS block (same convention as `user.routes.test.ts`).
 */
describe('Team routes', () => {
  it('requires authentication for GET /teams', async () => {
    const res = await request(app).get('/api/v1/teams').expect(401);

    expect(res.body).toMatchObject({
      success: false,
      statusCode: 401,
    });
    expect(res.body.message).toBe('Authentication required.');
  });

  it('requires authentication for POST /teams', async () => {
    const res = await request(app).post('/api/v1/teams').send({ name: 'Team X' }).expect(401);

    expect(res.body).toMatchObject({ success: false, statusCode: 401 });
  });
});

describe.runIf(process.env.RUN_DB_TESTS === '1')('Team routes (database)', () => {
  const createdUserIds: string[] = [];
  const suffix = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36);

  const tokenFor = async (userId: string, role: 'ADMIN' | 'HR') => {
    const jwt = await import('jsonwebtoken');
    const { env } = await import('../src/config/env.js');

    return jwt.default.sign({ userId, role }, env.ACCESS_TOKEN_SECRET, {
      algorithm: 'HS256',
      expiresIn: '5m',
    });
  };

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  it('lets an authenticated staff caller reach GET /teams', async () => {
    // Regression: this used to 401 with `Authentication required.` even with
    // a valid token, because the controller read the never-set `req.user`.
    const user = await prisma.user.create({
      data: {
        email: `teams.${suffix()}@example.com`,
        username: `teams.${suffix()}`,
        isEmailVerified: true,
        activeStatus: true,
        role: 'ADMIN',
      },
    });
    createdUserIds.push(user.id);

    const token = await tokenFor(user.id, 'ADMIN');
    const res = await request(app).get('/api/v1/teams').set('Authorization', `Bearer ${token}`).expect(200);

    expect(res.body).toMatchObject({ success: true, statusCode: 200 });
    expect(Array.isArray(res.body.data.teams)).toBe(true);
    expect(res.body.data.pagination).toMatchObject({ page: 1, limit: 20 });
  });
});
