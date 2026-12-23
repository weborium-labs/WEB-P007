import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

/**
 * Contract tests for the HR-owner assignment surface and the batch-interns
 * listing:
 *
 *  - `GET /batch/hr-candidates` — type-ahead source over active HR users
 *    (username/email contains, case-insensitive), ADMIN+HR only.
 *  - `PUT /batch/:batchId/hr` — full replacement of the owner set, ADMIN+HR.
 *  - `GET /batch/:batchId/interns` — every intern of a batch, placed in a
 *    team or not, ADMIN+HR only.
 *
 * `authenticate` resolves the caller from the database, so every
 * authenticated assertion lives in the RUN_DB_TESTS block (same convention
 * as `user.routes.test.ts` / `team.routes.test.ts`).
 */
describe('Batch HR routes (unauthenticated)', () => {
  it('requires authentication for GET /batch/hr-candidates', async () => {
    const res = await request(app).get('/api/v1/batch/hr-candidates').expect(401);

    expect(res.body).toMatchObject({ success: false, statusCode: 401 });
    expect(res.body.message).toBe('Authentication required.');
  });

  it('requires authentication for GET /batch/:batchId/interns', async () => {
    const res = await request(app)
      .get('/api/v1/batch/00000000-0000-4000-8000-000000000000/interns')
      .expect(401);

    expect(res.body).toMatchObject({ success: false, statusCode: 401 });
    expect(res.body.message).toBe('Authentication required.');
  });

  it('requires authentication for PUT /batch/:batchId/hr', async () => {
    const res = await request(app)
      .put('/api/v1/batch/00000000-0000-4000-8000-000000000000/hr')
      .send({ hrIds: [] })
      .expect(401);

    expect(res.body).toMatchObject({ success: false, statusCode: 401 });
  });
});

describe.runIf(process.env.RUN_DB_TESTS === '1')('Batch HR routes (database)', () => {
  const createdUserIds: string[] = [];
  const createdBatchIds: string[] = [];
  const suffix = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36);

  const createUser = async (role: 'ADMIN' | 'HR' | 'INTERN', username: string, active = true) => {
    const user = await prisma.user.create({
      data: {
        email: `${username}@example.com`,
        username,
        isEmailVerified: true,
        activeStatus: active,
        role,
      },
    });
    createdUserIds.push(user.id);
    return user;
  };

  const tokenFor = async (userId: string, role: 'ADMIN' | 'HR' | 'INTERN') => {
    const jwt = await import('jsonwebtoken');
    const { env } = await import('../src/config/env.js');

    return jwt.default.sign({ userId, role }, env.ACCESS_TOKEN_SECRET, {
      algorithm: 'HS256',
      expiresIn: '5m',
    });
  };

  const createBatch = async (token: string) => {
    const res = await request(app)
      .post('/api/v1/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: `HR assign ${suffix()}`,
        startDate: '2027-01-01',
        endDate: '2027-03-31',
      })
      .expect(201);

    createdBatchIds.push(res.body.data.id);
    return res.body.data as { id: string };
  };

  afterAll(async () => {
    await prisma.batch.deleteMany({ where: { id: { in: createdBatchIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  it('rejects a non-staff role on both endpoints (403)', async () => {
    const intern = await createUser('INTERN', `bint.${suffix()}`);
    const token = await tokenFor(intern.id, 'INTERN');

    const candidates = await request(app)
      .get('/api/v1/batch/hr-candidates')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(candidates.body).toMatchObject({ success: false, statusCode: 403 });

    const assign = await request(app)
      .put('/api/v1/batch/00000000-0000-4000-8000-000000000000/hr')
      .set('Authorization', `Bearer ${token}`)
      .send({ hrIds: [] })
      .expect(403);
    expect(assign.body).toMatchObject({ statusCode: 403 });
  });

  it('matches active HR users by username, case-insensitively', async () => {
    const tag = suffix();
    await createUser('HR', `ZedSearch${tag}`);
    const admin = await createUser('ADMIN', `badmin.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');

    const lower = await request(app)
      .get('/api/v1/batch/hr-candidates')
      .query({ search: `zedsearch${tag}` })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(lower.body.data.users).toEqual(
      expect.arrayContaining([expect.objectContaining({ username: `ZedSearch${tag}` })]),
    );

    const upper = await request(app)
      .get('/api/v1/batch/hr-candidates')
      .query({ search: `ZEDSEARCH${tag}` })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(upper.body.data.users).toEqual(
      expect.arrayContaining([expect.objectContaining({ username: `ZedSearch${tag}` })]),
    );
  });

  it('matches active HR users by email', async () => {
    const tag = suffix();
    await createUser('HR', `bhrmail.${tag}`);
    const admin = await createUser('ADMIN', `badmin2.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');

    const res = await request(app)
      .get('/api/v1/batch/hr-candidates')
      .query({ search: `bhrmail.${tag}@example.com` })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.data.users).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ email: `bhrmail.${tag}@example.com`, username: `bhrmail.${tag}` }),
      ]),
    );
  });

  it('excludes inactive HR users and non-HR roles', async () => {
    const tag = suffix();
    await createUser('HR', `bgone.${tag}`, false);
    await createUser('INTERN', `bint2.${tag}`);
    const activeHr = await createUser('HR', `bstays.${tag}`);
    const admin = await createUser('ADMIN', `badmin3.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');

    const res = await request(app)
      .get('/api/v1/batch/hr-candidates')
      .query({ search: tag })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const usernames = (res.body.data.users as Array<{ username: string }>).map((u) => u.username);
    expect(usernames).toContain(activeHr.username);
    expect(usernames).not.toContain(`bgone.${tag}`);
    expect(usernames).not.toContain(`bint2.${tag}`);
    // Only id/username/email ever leave the server.
    expect(Object.keys(res.body.data.users[0]).sort()).toEqual(['email', 'id', 'username']);
  });

  it('honours the limit parameter and rejects an oversized search (400)', async () => {
    const tag = suffix();
    for (let i = 0; i < 3; i += 1) {
      await createUser('HR', `bmany${i}.${tag}`);
    }
    const admin = await createUser('ADMIN', `badmin4.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');

    const limited = await request(app)
      .get('/api/v1/batch/hr-candidates')
      .query({ search: tag, limit: 2 })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(limited.body.data.users).toHaveLength(2);

    const tooLong = await request(app)
      .get('/api/v1/batch/hr-candidates')
      .query({ search: 'x'.repeat(101) })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(tooLong.body).toMatchObject({ success: false, statusCode: 400 });
  });

  it('replaces the HR owner set and reflects it on the staff view', async () => {
    const tag = suffix();
    const hrA = await createUser('HR', `bhra.${tag}`);
    const hrB = await createUser('HR', `bhrb.${tag}`);
    const admin = await createUser('ADMIN', `badmin5.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');

    const batch = await createBatch(token);

    const assigned = await request(app)
      .put(`/api/v1/batch/${batch.id}/hr`)
      .set('Authorization', `Bearer ${token}`)
      .send({ hrIds: [hrA.id, hrB.id] })
      .expect(200);
    expect(assigned.body.data.hr.map((u: { id: string }) => u.id).sort()).toEqual(
      [hrA.id, hrB.id].sort(),
    );

    const view = await request(app)
      .get(`/api/v1/batch/${batch.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(view.body.data.hr.map((u: { id: string }) => u.id).sort()).toEqual(
      [hrA.id, hrB.id].sort(),
    );

    // Full replace: an empty set clears every owner.
    const cleared = await request(app)
      .put(`/api/v1/batch/${batch.id}/hr`)
      .set('Authorization', `Bearer ${token}`)
      .send({ hrIds: [] })
      .expect(200);
    expect(cleared.body.data.hr).toEqual([]);
  });

  it('answers 404 for an unknown batch and 400 for a non-HR hrId', async () => {
    const tag = suffix();
    const intern = await createUser('INTERN', `bint3.${tag}`);
    const admin = await createUser('ADMIN', `badmin6.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');

    const missing = await request(app)
      .put('/api/v1/batch/00000000-0000-4000-8000-000000000000/hr')
      .set('Authorization', `Bearer ${token}`)
      .send({ hrIds: [] })
      .expect(404);
    expect(missing.body).toMatchObject({ statusCode: 404 });

    const batch = await createBatch(token);
    const wrongRole = await request(app)
      .put(`/api/v1/batch/${batch.id}/hr`)
      .set('Authorization', `Bearer ${token}`)
      .send({ hrIds: [intern.id] })
      .expect(400);
    expect(wrongRole.body.message).toBe('Every hrId must belong to an active HR user.');
  });

  it('answers 409 when assigning HR owners to an archived batch', async () => {
    const tag = suffix();
    const admin = await createUser('ADMIN', `badmin7.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');
    const batch = await createBatch(token);

    await request(app)
      .delete(`/api/v1/batch/${batch.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const res = await request(app)
      .put(`/api/v1/batch/${batch.id}/hr`)
      .set('Authorization', `Bearer ${token}`)
      .send({ hrIds: [] })
      .expect(409);
    expect(res.body.message).toBe('Archived batches cannot be edited. Restore the batch first.');
  });

  it('lists every intern of the batch, whether or not they are in a team', async () => {
    const tag = suffix();
    const admin = await createUser('ADMIN', `binsadmin.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');
    const batch = await createBatch(token);

    const placed = await createUser('INTERN', `bplaced.${tag}`);
    const unplaced = await createUser('INTERN', `bunplaced.${tag}`);
    await prisma.user.update({ where: { id: placed.id }, data: { batchId: batch.id } });
    await prisma.user.update({ where: { id: unplaced.id }, data: { batchId: batch.id } });

    const team = await prisma.team.create({ data: { name: `BTeam${tag}`, batchId: batch.id } });
    await prisma.user.update({
      where: { id: placed.id },
      data: { internTeams: { connect: [{ id: team.id }] } },
    });

    const res = await request(app)
      .get(`/api/v1/batch/${batch.id}/interns`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const interns = res.body.data.interns as Array<{
      id: string;
      username: string;
      teams: Array<{ name: string }>;
    }>;
    expect(interns.map((i) => i.id).sort()).toEqual([placed.id, unplaced.id].sort());

    // The whole point: an intern with no team is still listed, with details.
    expect(interns.find((i) => i.id === unplaced.id)?.teams).toEqual([]);
    expect(interns.find((i) => i.id === placed.id)?.teams).toEqual([
      expect.objectContaining({ name: `BTeam${tag}` }),
    ]);
    // Only the fields the details view renders leave the server.
    expect(Object.keys(interns[0]).sort()).toEqual(['email', 'id', 'teams', 'username']);
  });

  it('allows HR, rejects non-staff (403) and unknown batches (404) on /interns', async () => {
    const tag = suffix();
    const hr = await createUser('HR', `binshr.${tag}`);
    const intern = await createUser('INTERN', `bint4.${tag}`);
    const admin = await createUser('ADMIN', `binsadmin2.${tag}`);
    const adminToken = await tokenFor(admin.id, 'ADMIN');
    const batch = await createBatch(adminToken);

    const hrToken = await tokenFor(hr.id, 'HR');
    await request(app)
      .get(`/api/v1/batch/${batch.id}/interns`)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);

    const internToken = await tokenFor(intern.id, 'INTERN');
    const denied = await request(app)
      .get(`/api/v1/batch/${batch.id}/interns`)
      .set('Authorization', `Bearer ${internToken}`)
      .expect(403);
    expect(denied.body).toMatchObject({ success: false, statusCode: 403 });

    const missing = await request(app)
      .get('/api/v1/batch/00000000-0000-4000-8000-000000000000/interns')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
    expect(missing.body).toMatchObject({ statusCode: 404 });
  });
});
