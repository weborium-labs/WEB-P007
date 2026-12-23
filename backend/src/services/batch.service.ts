import { Role, type Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { BATCH_AUDIT, BATCH_ENTITY } from '../constants/batch.constants.js';
import type { AuthContext } from '../types/express.js';
import type { CreateBatchInput, ListBatchesQuery, ListHrCandidatesQuery, UpdateBatchInput } from '../validators/batch.validator.js';
import { ApiError } from '../utils/ApiError.js';
import { checkBatchDateRange, istEndOfDay, istStartOfDay, toIstDay } from '../utils/date.js';
import { recordAudit } from './audit.service.js';
import { randomBytes } from 'node:crypto';

export type Actor = AuthContext & { ipAddress?: string };

function generateBatchCode(): string {
  return `IISPPR-${randomBytes(4).toString('hex').toUpperCase()}`;
}

const staffSelect = {
  id: true,
  name: true,
  batchCode: true,
  startDate: true,
  endDate: true,
  isArchived: true,
  createdAt: true,
  updatedAt: true,
  hr: {
    select: { id: true, username: true, email: true },
    orderBy: { username: 'asc' },
  },
  _count: { select: { interns: true, teams: true } },
} satisfies Prisma.BatchSelect;


const publicSelect = {
  id: true,
  name: true,
  startDate: true,
  endDate: true,
} satisfies Prisma.BatchSelect;

type StaffRow = Prisma.BatchGetPayload<{ select: typeof staffSelect }>;
type PublicRow = Prisma.BatchGetPayload<{ select: typeof publicSelect }>;

export type BatchStatus = 'UPCOMING' | 'ONGOING' | 'COMPLETED';

const deriveStatus = (batch: { startDate: Date; endDate: Date }, now: Date): BatchStatus => {
  if (now < batch.startDate) return 'UPCOMING';
  if (now > batch.endDate) return 'COMPLETED';
  return 'ONGOING';
};

const baseView = (row: PublicRow, now: Date) => ({
  id: row.id,
  name: row.name,
  startDate: row.startDate,
  endDate: row.endDate,
  startDay: toIstDay(row.startDate),
  endDay: toIstDay(row.endDate),
  status: deriveStatus(row, now),
});

const toPublicView = (row: PublicRow, now: Date) => baseView(row, now);

const toStaffView = (row: StaffRow, now: Date) => ({
  ...baseView(row, now),
  isArchived: row.isArchived,
  createdAt: row.createdAt,
  batchCode: row.batchCode,
  updatedAt: row.updatedAt,
  hr: row.hr,
  counts: { interns: row._count.interns, teams: row._count.teams },
});

export type BatchStaffView = ReturnType<typeof toStaffView>;
export type BatchPublicView = ReturnType<typeof toPublicView>;

const isStaff = (role: Role): boolean => role === Role.ADMIN || role === Role.HR;

const notFound = () => new ApiError(404, 'Batch not found.');

/**
 * Batches an HR may act on: they own it (batch.hr) *or* are assigned to it as
 * a member (user.batchId) — the app links an HR to a batch either way, so both
 * grant access. Exported for the document routes, which scope identically.
 */
export const hrBatchScope = (actor: Actor): Prisma.BatchWhereInput => ({
  OR: [
    { hr: { some: { id: actor.userId } } },
    ...(actor.batchId ? [{ id: actor.batchId }] : []),
  ],
});

const manageScope = (actor: Actor): Prisma.BatchWhereInput =>
  actor.role === Role.ADMIN ? {} : hrBatchScope(actor);

const viewScope = (actor: Actor, now: Date): Prisma.BatchWhereInput => {
  switch (actor.role) {
    case Role.ADMIN:
      return {};

    case Role.HR:
      return { isArchived: false, ...hrBatchScope(actor) };

    case Role.GPM:
      return {
        isArchived: false,
        teams: {
          some: {
            OR: [{ gpmId: actor.userId }, { groupManagers: { some: { id: actor.userId } } }],
          },
        },
      };

    case Role.INTERN:
      return {
        isArchived: false,
        OR: [...(actor.batchId ? [{ id: actor.batchId }] : []), { endDate: { gte: now } }],
      };

    default:
      return { id: { in: [] } };
  }
};

const statusWhere = (status: NonNullable<ListBatchesQuery['status']>, now: Date): Prisma.BatchWhereInput => {
  switch (status) {
    case 'upcoming':
      return { startDate: { gt: now } };
    case 'ongoing':
      return { startDate: { lte: now }, endDate: { gte: now } };
    case 'completed':
      return { endDate: { lt: now } };
  }
};

const assertAssignableHr = async (tx: Prisma.TransactionClient, hrIds: string[]): Promise<void> => {
  if (hrIds.length === 0) return;

  const users = await tx.user.findMany({
    where: { id: { in: hrIds } },
    select: { id: true, role: true, activeStatus: true },
  });

  const byId = new Map(users.map((user) => [user.id, user]));

  const invalid = hrIds.filter((id) => {
    const user = byId.get(id);
    return !user || user.role !== Role.HR || !user.activeStatus;
  });

  if (invalid.length > 0) {
    throw new ApiError(
      400,
      'Every hrId must belong to an active HR user.',
      invalid.map((id) => ({
        location: 'body',
        path: 'hrIds',
        message: `${id} is not an active HR user.`,
        code: 'invalid_hr',
      })),
    );
  }
};

const assertNameAvailable = async (tx: Prisma.TransactionClient, name: string, excludeId?: string): Promise<void> => {
  const clash = await tx.batch.findFirst({
    where: {
      isArchived: false,
      name: { equals: name, mode: 'insensitive' },
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
    select: { id: true },
  });

  if (clash) {
    throw new ApiError(409, 'An active batch with this name already exists.');
  }
};

export async function listBatches(actor: Actor, query: ListBatchesQuery) {
  const now = new Date();
  const and: Prisma.BatchWhereInput[] = [viewScope(actor, now)];

  if (actor.role === Role.ADMIN) {
    if (query.archived === 'exclude') and.push({ isArchived: false });
    if (query.archived === 'only') and.push({ isArchived: true });
  }

  if (query.search) {
    and.push({ name: { contains: query.search, mode: 'insensitive' } });
  }

  if (query.status) {
    and.push(statusWhere(query.status, now));
  }

  const where: Prisma.BatchWhereInput = { AND: and };
  const orderBy: Prisma.BatchOrderByWithRelationInput[] = [
    { [query.sortBy]: query.order },
    { id: 'asc' },
  ];
  const paging = {
    skip: (query.page - 1) * query.limit,
    take: query.limit,
  };

  const total = await prisma.batch.count({ where });

  const items = isStaff(actor.role)
    ? (
      await prisma.batch.findMany({
        where,
        orderBy,
        ...paging,
        select: staffSelect,
      })
    ).map((row) => toStaffView(row, now))
    : (
      await prisma.batch.findMany({
        where,
        orderBy,
        ...paging,
        select: publicSelect,
      })
    ).map((row) => toPublicView(row, now));

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getBatch(actor: Actor, batchId: string) {
  const now = new Date();
  const where: Prisma.BatchWhereInput = {
    AND: [{ id: batchId }, viewScope(actor, now)],
  };

  if (isStaff(actor.role)) {
    const row = await prisma.batch.findFirst({ where, select: staffSelect });
    if (!row) throw notFound();
    return toStaffView(row, now);
  }

  const row = await prisma.batch.findFirst({ where, select: publicSelect });
  if (!row) throw notFound();
  return toPublicView(row, now);
}

export async function createBatch(actor: Actor, input: CreateBatchInput) {
  let hrIds: string[];

  if (actor.role === Role.HR) {
    if (input.hrIds && input.hrIds.length > 0) {
      throw new ApiError(403, 'Only an Admin can assign HR owners. You become the owner automatically.');
    }
    hrIds = [actor.userId];
  } else {
    hrIds = input.hrIds ?? [];
  }

  const startDate = istStartOfDay(input.startDate);
  const endDate = istEndOfDay(input.endDate);

  return prisma.$transaction(async (tx) => {
    if (actor.role !== Role.HR) {
      await assertAssignableHr(tx, hrIds);
    }
    await assertNameAvailable(tx, input.name);

    const created = await tx.batch.create({
      data: {
        name: input.name,
        startDate,
        endDate,
        batchCode: generateBatchCode(),
        hr: { connect: hrIds.map((id) => ({ id })) },
        conversation: { create: {} }, // CHAT-03
      },
      select: staffSelect,
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: BATCH_AUDIT.CREATE,
      entityType: BATCH_ENTITY,
      entityId: created.id,
      newValue: {
        name: created.name,
        startDate: input.startDate,
        endDate: input.endDate,
        hrIds,
      },
      ipAddress: actor.ipAddress,
    });

    return toStaffView(created, new Date());
  });
}

export async function updateBatch(actor: Actor, batchId: string, input: UpdateBatchInput) {
  return prisma.$transaction(async (tx) => {
    const now = new Date();

    const existing = await tx.batch.findFirst({
      where: { AND: [{ id: batchId }, manageScope(actor)] },
      select: staffSelect,
    });

    if (!existing) throw notFound();

    if (existing.isArchived) {
      throw new ApiError(409, 'Archived batches cannot be edited. Restore the batch first.');
    }

    const current = {
      name: existing.name,
      startDate: toIstDay(existing.startDate),
      endDate: toIstDay(existing.endDate),
    };
    const next = {
      name: input.name ?? current.name,
      startDate: input.startDate ?? current.startDate,
      endDate: input.endDate ?? current.endDate,
    };

    const changed = (Object.keys(next) as Array<keyof typeof next>).filter((key) => next[key] !== current[key]);
    if (changed.length === 0) return toStaffView(existing, now);

    const range = checkBatchDateRange(next.startDate, next.endDate);
    if (!range.ok) {
      throw new ApiError(400, 'Validation failed.', [
        {
          location: 'body',
          path: 'endDate',
          message: range.message,
          code: 'custom',
        },
      ]);
    }

    if (changed.includes('startDate') && existing.startDate <= now) {
      throw new ApiError(409, 'The start date cannot be changed after the batch has started.');
    }

    if (changed.includes('name')) {
      await assertNameAvailable(tx, next.name, batchId);
    }

    const data: Prisma.BatchUpdateInput = {};
    if (changed.includes('name')) data.name = next.name;
    if (changed.includes('startDate')) {
      data.startDate = istStartOfDay(next.startDate);
    }
    if (changed.includes('endDate')) {
      data.endDate = istEndOfDay(next.endDate);
    }

    const updated = await tx.batch.update({
      where: { id: batchId },
      data,
      select: staffSelect,
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: BATCH_AUDIT.UPDATE,
      entityType: BATCH_ENTITY,
      entityId: batchId,
      oldValue: Object.fromEntries(changed.map((k) => [k, current[k]])),
      newValue: Object.fromEntries(changed.map((k) => [k, next[k]])),
      ipAddress: actor.ipAddress,
    });

    return toStaffView(updated, now);
  });
}

export async function setBatchHr(actor: Actor, batchId: string, hrIds: string[]) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.batch.findFirst({
      where: { AND: [{ id: batchId }, manageScope(actor)] },
      select: staffSelect,
    });

    if (!existing) throw notFound();

    if (existing.isArchived) {
      throw new ApiError(409, 'Archived batches cannot be edited. Restore the batch first.');
    }

    await assertAssignableHr(tx, hrIds);

    const updated = await tx.batch.update({
      where: { id: batchId },
      data: { hr: { set: hrIds.map((id) => ({ id })) } },
      select: staffSelect,
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: BATCH_AUDIT.ASSIGN_HR,
      entityType: BATCH_ENTITY,
      entityId: batchId,
      oldValue: { hrIds: existing.hr.map((hr) => hr.id) },
      newValue: { hrIds },
      ipAddress: actor.ipAddress,
    });

    return toStaffView(updated, new Date());
  });
}

/**
 * GET /batch/hr-candidates — active HR users whose username or email
 * matches the search, for the owner-assignment type-ahead. Only fields the
 * assignment UI already displays (id, username, email) leave the server, and
 * only for ADMIN/HR callers (route-level `authorize`).
 */
export async function listHrCandidates(query: ListHrCandidatesQuery) {
  const { search, limit } = query;

  const users = await prisma.user.findMany({
    where: {
      activeStatus: true,
      role: Role.HR,
      ...(search
        ? {
            OR: [
              { username: { contains: search, mode: 'insensitive' as const } },
              { email: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    },
    select: { id: true, username: true, email: true },
    orderBy: { username: 'asc' },
    take: limit,
  });

  return { users };
}

/**
 * GET /batch/:batchId/interns — every user linked to the batch, whether or
 * not they have been placed in a team. `GET /teams?batchId=` only carries
 * placed interns, so the details view needs this to show the rest too. Only
 * the fields the UI renders leave the server (id, username, email + team
 * names); returns `null` for an unknown batch so the controller can 404.
 */
export async function listBatchInterns(batchId: string) {
  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    select: { id: true },
  });

  if (!batch) return null;

  const interns = await prisma.user.findMany({
    where: { batchId },
    select: {
      id: true,
      username: true,
      email: true,
      internTeams: {
        select: { id: true, name: true },
        orderBy: { name: 'asc' as const },
      },
    },
    orderBy: { username: 'asc' },
  });

  return {
    interns: interns.map(({ internTeams, ...intern }) => ({ ...intern, teams: internTeams })),
  };
}

export async function archiveBatch(actor: Actor, batchId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.batch.findUnique({
      where: { id: batchId },
      select: { id: true, isArchived: true },
    });

    if (!existing) throw notFound();

    if (existing.isArchived) {
      throw new ApiError(409, 'Batch is already archived.');
    }

    const updated = await tx.batch.update({
      where: { id: batchId },
      data: { isArchived: true },
      select: staffSelect,
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: BATCH_AUDIT.ARCHIVE,
      entityType: BATCH_ENTITY,
      entityId: batchId,
      oldValue: { isArchived: false },
      newValue: { isArchived: true },
      ipAddress: actor.ipAddress,
    });

    return toStaffView(updated, new Date());
  });
}

export async function restoreBatch(actor: Actor, batchId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.batch.findUnique({
      where: { id: batchId },
      select: { id: true, name: true, isArchived: true },
    });

    if (!existing) throw notFound();

    if (!existing.isArchived) {
      throw new ApiError(409, 'Batch is not archived.');
    }

    await assertNameAvailable(tx, existing.name, batchId);

    const updated = await tx.batch.update({
      where: { id: batchId },
      data: { isArchived: false },
      select: staffSelect,
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: BATCH_AUDIT.RESTORE,
      entityType: BATCH_ENTITY,
      entityId: batchId,
      oldValue: { isArchived: true },
      newValue: { isArchived: false },
      ipAddress: actor.ipAddress,
    });

    return toStaffView(updated, new Date());
  });
}


export type InternAccessStatus =
  | 'NOT_ASSIGNED'
  | BatchStatus
  | 'ARCHIVED';

export async function getInternAccess(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      batch: {
        select: {
          id: true,
          name: true,
          startDate: true,
          endDate: true,
          isArchived: true,
        },
      },
    },
  });

  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  if (user.role !== Role.INTERN) {
    throw new ApiError(403, 'This endpoint is only available to interns.');
  }

  if (!user.batch) {
    return {
      accessStatus: 'NOT_ASSIGNED' as const,
      canAccessDashboard: false,
      batch: null,
    };
  }

  const now = new Date();

  const accessStatus: InternAccessStatus = user.batch.isArchived
    ? 'ARCHIVED'
    : deriveStatus(user.batch, now);

  return {
    accessStatus,
    canAccessDashboard: accessStatus === 'ONGOING',
    batch: {
      id: user.batch.id,
      name: user.batch.name,
      startDate: user.batch.startDate,
      endDate: user.batch.endDate,
      startDay: toIstDay(user.batch.startDate),
      endDay: toIstDay(user.batch.endDate),
    },
  };
}