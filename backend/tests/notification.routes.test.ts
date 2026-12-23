import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

/**
 * Contract tests for the notification audiences:
 *
 *  - `POST /notifications/bulk` — BATCH / TEAM / USER audiences, each scoped
 *    to the actor: an HR may only reach batches they own or belong to, the
 *    teams inside them, and any user sitting in one of those batches (team
 *    or no team). GPM reaches only teams they manage, ADMIN is unscoped.
 *  - `POST /notifications` — the same scope now applies to the single-user
 *    route, which previously trusted any userId.
 *
 * `authenticate` resolves the caller from the database, so every
 * authenticated assertion lives in the RUN_DB_TESTS block (same convention
 * as `batch.routes.test.ts` / `team.routes.test.ts`).
 */
describe('Notification routes (unauthenticated)', () => {
  it('requires authentication for POST /notifications', async () => {
    const res = await request(app)
      .post('/api/v1/notifications')
      .send({ userId: '00000000-0000-4000-8000-000000000000', title: 't', message: 'm' })
      .expect(401);

    expect(res.body).toMatchObject({ success: false, statusCode: 401 });
    expect(res.body.message).toBe('Authentication required.');
  });

  it('requires authentication for POST /notifications/bulk', async () => {
    const res = await request(app)
      .post('/api/v1/notifications/bulk')
      .send({
        audience: { type: 'BATCH', batchId: '00000000-0000-4000-8000-000000000000' },
        title: 't',
        message: 'm',
      })
      .expect(401);

    expect(res.body).toMatchObject({ success: false, statusCode: 401 });
    expect(res.body.message).toBe('Authentication required.');
  });
});

describe.runIf(process.env.RUN_DB_TESTS === '1')('Notification routes (database)', () => {
  const createdUserIds: string[] = [];
  const createdBatchIds: string[] = [];
  const createdTeamIds: string[] = [];
  const suffix = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36);

  type Role = 'ADMIN' | 'HR' | 'GPM' | 'INTERN';

  const createUser = async (role: Role, username: string) => {
    const user = await prisma.user.create({
      data: {
        email: `${username}@example.com`,
        username,
        isEmailVerified: true,
        activeStatus: true,
        role,
      },
    });
    createdUserIds.push(user.id);
    return user;
  };

  const tokenFor = async (userId: string, role: Role) => {
    const jwt = await import('jsonwebtoken');
    const { env } = await import('../src/config/env.js');

    return jwt.default.sign({ userId, role }, env.ACCESS_TOKEN_SECRET, {
      algorithm: 'HS256',
      expiresIn: '5m',
    });
  };

  /** Batch owned by the given HR (via the admin HR-owner endpoint). */
  const createBatchOwnedBy = async (adminToken: string, hrId: string) => {
    const batchId = await createBatch(adminToken);

    await request(app)
      .put(`/api/v1/batch/${batchId}/hr`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ hrIds: [hrId] })
      .expect(200);

    return batchId;
  };

  /** Plain batch with no HR owner — used as "someone else's" batch. */
  const createBatch = async (adminToken: string) => {
    const created = await request(app)
      .post('/api/v1/batch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Notify ${suffix()}`,
        startDate: '2027-01-01',
        endDate: '2027-03-31',
      })
      .expect(201);
    const batchId = created.body.data.id as string;
    createdBatchIds.push(batchId);
    return batchId;
  };

  const placeIntern = async (batchId: string, username: string) => {
    const intern = await createUser('INTERN', username);
    await prisma.user.update({ where: { id: intern.id }, data: { batchId } });
    return intern;
  };

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.team.deleteMany({ where: { id: { in: createdTeamIds } } });
    await prisma.batch.deleteMany({ where: { id: { in: createdBatchIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  const message = { title: 'Standup moved', message: 'Daily standup is at 10:30 now.' };

  it('rejects every audience for interns (403) before touching the payload', async () => {
    const intern = await createUser('INTERN', `nint.${suffix()}`);
    const token = await tokenFor(intern.id, 'INTERN');

    const bulk = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({
        audience: { type: 'BATCH', batchId: '00000000-0000-4000-8000-000000000000' },
        ...message,
      })
      .expect(403);
    expect(bulk.body).toMatchObject({ success: false, statusCode: 403 });

    const single = await request(app)
      .post('/api/v1/notifications')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: '00000000-0000-4000-8000-000000000000', ...message })
      .expect(403);
    expect(single.body).toMatchObject({ statusCode: 403 });
  }, 20_000);

  it('validates the USER audience shape (400 on a bad id or unknown type)', async () => {
    const tag = suffix();
    const admin = await createUser('ADMIN', `nadm.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');

    const badId = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({ audience: { type: 'USER', userId: 'not-a-uuid' }, ...message })
      .expect(400);
    expect(badId.body).toMatchObject({ success: false, statusCode: 400 });

    const badType = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({ audience: { type: 'EVERYONE' }, ...message })
      .expect(400);
    expect(badType.body).toMatchObject({ statusCode: 400 });
  }, 20_000);

  it('lets an HR notify their own batch (BATCH) and denies a foreign one', async () => {
    const tag = suffix();
    const hr = await createUser('HR', `nhr.${tag}`);
    const admin = await createUser('ADMIN', `nadm2.${tag}`);
    const adminToken = await tokenFor(admin.id, 'ADMIN');
    const hrToken = await tokenFor(hr.id, 'HR');

    const batchId = await createBatchOwnedBy(adminToken, hr.id);
    const one = await placeIntern(batchId, `none.${tag}`);
    const two = await placeIntern(batchId, `ntwo.${tag}`);
    // An inactive intern is never a recipient.
    const inactive = await createUser('INTERN', `ninactive.${tag}`);
    await prisma.user.update({
      where: { id: inactive.id },
      data: { batchId, activeStatus: false },
    });

    const mine = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ audience: { type: 'BATCH', batchId }, ...message })
      .expect(201);
    expect(mine.body.data).toEqual({
      audienceType: 'BATCH',
      recipientCount: 2,
      createdCount: 2,
    });

    // The rows really exist, one per recipient, and the inactive intern got none.
    const rows = await prisma.notification.findMany({
      where: { userId: { in: [one.id, two.id, inactive.id] }, title: message.title },
      select: { userId: true },
    });
    expect(rows.map((r) => r.userId).sort()).toEqual([one.id, two.id].sort());

    const otherBatch = await createBatch(adminToken);
    const foreign = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ audience: { type: 'BATCH', batchId: otherBatch }, ...message })
      .expect(404);
    expect(foreign.body).toMatchObject({ statusCode: 404 });
  }, 20_000);

  it('scopes the TEAM audience to teams inside the HR batches', async () => {
    const tag = suffix();
    const hr = await createUser('HR', `nhrteam.${tag}`);
    const admin = await createUser('ADMIN', `nadm3.${tag}`);
    const adminToken = await tokenFor(admin.id, 'ADMIN');
    const hrToken = await tokenFor(hr.id, 'HR');

    const batchId = await createBatchOwnedBy(adminToken, hr.id);
    const otherBatch = await createBatch(adminToken);

    const team = await prisma.team.create({
      data: { name: `NTeam${tag}`, batchId },
    });
    createdTeamIds.push(team.id);
    const foreignTeam = await prisma.team.create({
      data: { name: `NForeign${tag}`, batchId: otherBatch },
    });
    createdTeamIds.push(foreignTeam.id);

    const placed = await placeIntern(batchId, `nplaced.${tag}`);
    await prisma.user.update({
      where: { id: placed.id },
      data: { internTeams: { connect: [{ id: team.id }] } },
    });

    const mine = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ audience: { type: 'TEAM', teamId: team.id }, ...message })
      .expect(201);
    expect(mine.body.data).toEqual({
      audienceType: 'TEAM',
      recipientCount: 1,
      createdCount: 1,
    });

    const foreign = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ audience: { type: 'TEAM', teamId: foreignTeam.id }, ...message })
      .expect(404);
    expect(foreign.body).toMatchObject({ statusCode: 404 });
  }, 20_000);

  it('scopes the USER audience to users in the HR batches, team or no team', async () => {
    const tag = suffix();
    const hr = await createUser('HR', `nhruser.${tag}`);
    const admin = await createUser('ADMIN', `nadm4.${tag}`);
    const adminToken = await tokenFor(admin.id, 'ADMIN');
    const hrToken = await tokenFor(hr.id, 'HR');

    const batchId = await createBatchOwnedBy(adminToken, hr.id);
    const otherBatch = await createBatch(adminToken);

    // In scope with a team.
    const team = await prisma.team.create({ data: { name: `NUTeam${tag}`, batchId } });
    createdTeamIds.push(team.id);
    const placed = await placeIntern(batchId, `nuplaced.${tag}`);
    await prisma.user.update({
      where: { id: placed.id },
      data: { internTeams: { connect: [{ id: team.id }] } },
    });
    // In scope with NO team — still reachable.
    const unplaced = await placeIntern(batchId, `nunplaced.${tag}`);
    // Out of scope: exists, but in another batch.
    const outsider = await placeIntern(otherBatch, `noutsider.${tag}`);
    // Out of scope: exists, but in no batch at all.
    const homeless = await createUser('INTERN', `nhomeless.${tag}`);

    const toUser = (userId: string) =>
      request(app)
        .post('/api/v1/notifications/bulk')
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ audience: { type: 'USER', userId }, ...message });

    const withTeam = await toUser(placed.id).expect(201);
    expect(withTeam.body.data).toEqual({
      audienceType: 'USER',
      recipientCount: 1,
      createdCount: 1,
    });

    const noTeam = await toUser(unplaced.id).expect(201);
    expect(noTeam.body.data).toMatchObject({ audienceType: 'USER', createdCount: 1 });

    // Same user, same message, single route — same scope.
    const single = await request(app)
      .post('/api/v1/notifications')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ userId: unplaced.id, ...message })
      .expect(201);
    expect(single.body.data).toMatchObject({ userId: unplaced.id });

    const otherBatchUser = await toUser(outsider.id).expect(403);
    expect(otherBatchUser.body).toMatchObject({
      statusCode: 403,
      message: 'You can only notify users in your assigned batches.',
    });

    const noBatchUser = await toUser(homeless.id).expect(403);
    expect(noBatchUser.body).toMatchObject({
      statusCode: 403,
      message: 'You can only notify users in your assigned batches.',
    });

    const unknown = await toUser('00000000-0000-4000-8000-000000000000').expect(404);
    expect(unknown.body).toMatchObject({
      statusCode: 404,
      message: 'Notification recipient not found.',
    });
  }, 20_000);

  it('keeps ADMIN unscoped on both routes and rejects an unknown user (404)', async () => {
    const tag = suffix();
    const admin = await createUser('ADMIN', `nadm5.${tag}`);
    const token = await tokenFor(admin.id, 'ADMIN');

    const target = await createUser('INTERN', `ntarget.${tag}`);

    const single = await request(app)
      .post('/api/v1/notifications')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: target.id, ...message })
      .expect(201);
    expect(single.body.data).toMatchObject({ userId: target.id, title: message.title });

    const bulk = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({ audience: { type: 'USER', userId: target.id }, ...message })
      .expect(201);
    expect(bulk.body.data).toMatchObject({ audienceType: 'USER', createdCount: 1 });

    const unknown = await request(app)
      .post('/api/v1/notifications')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: '00000000-0000-4000-8000-000000000000', ...message })
      .expect(404);
    expect(unknown.body).toMatchObject({ statusCode: 404 });
  }, 20_000);

  it('lets a GPM notify only interns in teams they manage', async () => {
    const tag = suffix();
    const gpm = await createUser('GPM', `ngpm.${tag}`);
    const admin = await createUser('ADMIN', `nadm6.${tag}`);
    const adminToken = await tokenFor(admin.id, 'ADMIN');
    const gpmToken = await tokenFor(gpm.id, 'GPM');

    const batchId = await createBatch(adminToken);
    const managed = await prisma.team.create({
      data: { name: `NManaged${tag}`, batchId, gpmId: gpm.id },
    });
    createdTeamIds.push(managed.id);
    const otherTeam = await prisma.team.create({
      data: { name: `NOther${tag}`, batchId },
    });
    createdTeamIds.push(otherTeam.id);

    const mine = await placeIntern(batchId, `ngpmint.${tag}`);
    await prisma.user.update({
      where: { id: mine.id },
      data: { internTeams: { connect: [{ id: managed.id }] } },
    });
    const theirs = await placeIntern(batchId, `ntheirint.${tag}`);
    await prisma.user.update({
      where: { id: theirs.id },
      data: { internTeams: { connect: [{ id: otherTeam.id }] } },
    });

    const ok = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${gpmToken}`)
      .send({ audience: { type: 'USER', userId: mine.id }, ...message })
      .expect(201);
    expect(ok.body.data).toMatchObject({ createdCount: 1 });

    const denied = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${gpmToken}`)
      .send({ audience: { type: 'USER', userId: theirs.id }, ...message })
      .expect(403);
    expect(denied.body).toMatchObject({
      statusCode: 403,
      message: 'You can only notify interns in teams you manage.',
    });

    // A GPM still cannot go batch-wide.
    const batchWide = await request(app)
      .post('/api/v1/notifications/bulk')
      .set('Authorization', `Bearer ${gpmToken}`)
      .send({ audience: { type: 'BATCH', batchId }, ...message })
      .expect(403);
    expect(batchWide.body).toMatchObject({ statusCode: 403 });
  }, 20_000);
});
