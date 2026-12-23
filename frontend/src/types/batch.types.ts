import { z } from 'zod';

/**
 * Zod contracts for the batch surface (`/batch/*`, plus `GET /teams?batchId=`).
 *
 * The payload and query schemas mirror `backend/src/validators/batch.validator.ts`
 * one-to-one — same bounds, same date rules, same messages — so client-side
 * validation matches what the server will actually accept. Response schemas
 * are parsed in `services/batch.service.ts` before anything reaches a
 * component, so a malformed or unexpected payload fails loudly in the service
 * instead of rendering `undefined` deep inside the page.
 */

/* ------------------------------------------------------------------ */
/* Enums (mirrored from backend constants)                             */
/* ------------------------------------------------------------------ */

/** Query values accepted by `GET /batch?status=`. */
export const BATCH_STATUS_FILTERS = ['upcoming', 'ongoing', 'completed'] as const;
export type BatchStatusFilter = (typeof BATCH_STATUS_FILTERS)[number];

/** Derived row status returned by the API (`deriveStatus` server-side). */
export const BATCH_ROW_STATUSES = ['UPCOMING', 'ONGOING', 'COMPLETED'] as const;
export type BatchRowStatus = (typeof BATCH_ROW_STATUSES)[number];

/** `archived` query values — honoured for Admin only, ignored for HR. */
export const ARCHIVE_FILTERS = ['exclude', 'include', 'only'] as const;
export type ArchiveFilter = (typeof ARCHIVE_FILTERS)[number];

export const BATCH_SORT_FIELDS = ['startDate', 'endDate', 'name', 'createdAt'] as const;
export type BatchSortField = (typeof BATCH_SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

/**
 * UI sort keys (labels and the `sortBy`/`order` mapping live in
 * `data/batch.data.ts`, mirroring the admin `SORT_KEYS` / `SORT_QUERY` split).
 */
export const BATCH_SORT_KEYS = ['start-desc', 'start-asc', 'name-asc', 'end-asc'] as const;
export type BatchSortKey = (typeof BATCH_SORT_KEYS)[number];

/** Status options as the page's URL state sees them (`all` = no filter). */
export const BATCH_STATUS_UI_FILTERS = ['all', 'upcoming', 'ongoing', 'completed'] as const;
export type BatchStatusUiFilter = (typeof BATCH_STATUS_UI_FILTERS)[number];

/* ------------------------------------------------------------------ */
/* Primitives (mirror batch.validator.ts)                              */
/* ------------------------------------------------------------------ */

/** Letters/digits first, then letters, digits, space and _ - ( ) . , & / */
const BATCH_NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} _\-().,&/]*$/u;

const BATCH_NAME_MIN_LENGTH = 2;
const BATCH_NAME_MAX_LENGTH = 100;
const MAX_BATCH_DURATION_DAYS = 366;
const MAX_PAGE_SIZE = 100;
/** Mirrors `MAX_HR_PER_BATCH` in the backend's batch constants. */
const MAX_HR_PER_BATCH = 20;

const batchName = z
  .string({ error: 'Batch name must be a string.' })
  .trim()
  .min(BATCH_NAME_MIN_LENGTH, {
    error: `Batch name must be at least ${BATCH_NAME_MIN_LENGTH} characters.`,
  })
  .max(BATCH_NAME_MAX_LENGTH, {
    error: `Batch name must be at most ${BATCH_NAME_MAX_LENGTH} characters.`,
  })
  .regex(BATCH_NAME_PATTERN, {
    error: 'Batch name contains unsupported characters.',
  })
  .transform((value) => value.replace(/\s+/g, ' '));

/** Calendar day in IST, `YYYY-MM-DD`. Real dates only (no 2026-02-31). */
const calendarDay = (label: string) =>
  z.iso.date({ error: `${label} must be a valid date in YYYY-MM-DD format.` });

/* ------------------------------------------------------------------ */
/* Date rules (mirror backend utils/date.ts)                           */
/* ------------------------------------------------------------------ */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar day in IST — same computation as the backend's `todayIst()`. */
const todayIst = (now: Date = new Date()): string =>
  new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

const daysBetween = (startDay: string, endDay: string): number =>
  Math.round((Date.parse(`${endDay}T00:00:00Z`) - Date.parse(`${startDay}T00:00:00Z`)) / DAY_MS);

/** BAT-03 plus the duration bound, with the backend's exact messages. */
const checkBatchDateRange = (
  startDay: string,
  endDay: string,
): { ok: true } | { ok: false; message: string } => {
  if (endDay < startDay) {
    return { ok: false, message: 'End date cannot be earlier than the start date.' };
  }
  if (daysBetween(startDay, endDay) > MAX_BATCH_DURATION_DAYS) {
    return { ok: false, message: `A batch cannot run longer than ${MAX_BATCH_DURATION_DAYS} days.` };
  }
  return { ok: true };
};

/* ------------------------------------------------------------------ */
/* Request schemas (mirror createBatchSchema / updateBatchSchema)      */
/* ------------------------------------------------------------------ */

/**
 * `POST /batch` — name + date range. A batch whose end date is already in
 * the past cannot be created; `hrIds` is deliberately omitted (optional
 * server-side, and HR owners are auto-assigned for HR callers).
 */
export const createBatchSchema = z
  .strictObject({
    name: batchName,
    startDate: calendarDay('startDate'),
    endDate: calendarDay('endDate'),
  })
  .superRefine((value, ctx) => {
    const range = checkBatchDateRange(value.startDate, value.endDate);

    if (!range.ok) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: range.message });
      return;
    }

    if (value.endDate < todayIst()) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date cannot be in the past.' });
    }
  });

/**
 * `PATCH /batch/:batchId` — partial update; the server cross-checks against
 * stored dates when only one of the two is sent, so the form always sends
 * both changed dates together. No past-date rule here (mirrors the server).
 */
export const updateBatchSchema = z
  .strictObject({
    name: batchName.optional(),
    startDate: calendarDay('startDate').optional(),
    endDate: calendarDay('endDate').optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    error: 'Provide at least one field to update.',
  })
  .superRefine((value, ctx) => {
    if (value.startDate && value.endDate) {
      const range = checkBatchDateRange(value.startDate, value.endDate);

      if (!range.ok) {
        ctx.addIssue({ code: 'custom', path: ['endDate'], message: range.message });
      }
    }
  });

export type CreateBatchPayload = z.infer<typeof createBatchSchema>;
export type UpdateBatchPayload = z.infer<typeof updateBatchSchema>;

/* ------------------------------------------------------------------ */
/* List query (mirror listBatchesQuerySchema)                           */
/* ------------------------------------------------------------------ */

/** Explicit values sent on every list request (the server defaults otherwise). */
export const listBatchesParamsSchema = z.object({
  page: z.number().int().min(1),
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE),
  search: z.string().trim().min(1).max(BATCH_NAME_MAX_LENGTH).optional(),
  status: z.enum(BATCH_STATUS_FILTERS).optional(),
  /** Admin only; ignored for every other role (mirrors the server). */
  archived: z.enum(ARCHIVE_FILTERS),
  sortBy: z.enum(BATCH_SORT_FIELDS),
  order: z.enum(SORT_ORDERS),
});

export type ListBatchesParams = z.infer<typeof listBatchesParamsSchema>;

/** URL search-param state of the list page — invalid values fall back (`.catch`). */
export const batchSearchStateSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  q: z.string().max(BATCH_NAME_MAX_LENGTH).catch(''),
  status: z.enum(BATCH_STATUS_UI_FILTERS).catch('all'),
  sort: z.enum(BATCH_SORT_KEYS).catch('start-desc'),
  archived: z.enum(ARCHIVE_FILTERS).catch('exclude'),
});

export type BatchSearchState = z.infer<typeof batchSearchStateSchema>;

/* ------------------------------------------------------------------ */
/* Response schemas                                                     */
/* ------------------------------------------------------------------ */

export const batchHrUserSchema = z.object({
  id: z.string().min(1),
  username: z.string(),
  email: z.string(),
});
export type BatchHrUser = z.infer<typeof batchHrUserSchema>;

/* ------------------------------------------------------------------ */
/* HR assignment (mirror assignBatchHrSchema / hrCandidatesQuerySchema) */
/* ------------------------------------------------------------------ */

/** Same bounds and messages as the backend's `hrIdList`. */
const hrIdList = z
  .array(
    z.uuid({ error: 'hrIds must be an array of UUIDs.' }),
    { error: 'hrIds must be an array of UUIDs.' },
  )
  .max(MAX_HR_PER_BATCH, {
    error: `A batch can have at most ${MAX_HR_PER_BATCH} HR owners.`,
  })
  .refine((ids) => new Set(ids).size === ids.length, {
    error: 'hrIds must not contain duplicates.',
  });

/** `PUT /batch/:batchId/hr` — full replacement of the owner set (ADMIN/HR). */
export const assignHrSchema = z.strictObject({
  hrIds: hrIdList,
});

export type AssignHrPayload = z.infer<typeof assignHrSchema>;

/** `GET /batch/hr-candidates` query (limit is coerced; server defaults to 10). */
export const hrCandidatesParamsSchema = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  limit: z.number().int().min(1).max(50).default(10),
});

export type HrCandidatesParams = z.infer<typeof hrCandidatesParamsSchema>;

/** One candidate of `GET /batch/hr-candidates` — id, username, email only. */
export const hrCandidateSchema = batchHrUserSchema;
export type BatchHrCandidate = z.infer<typeof hrCandidateSchema>;

export const hrCandidatesResponseSchema = z.object({
  users: z.array(hrCandidateSchema),
});

export type HrCandidatesResponse = z.infer<typeof hrCandidatesResponseSchema>;

/** Staff view of one batch (`toStaffView` in the backend). */
export const batchStaffViewSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  /** IST calendar days (`YYYY-MM-DD`) — what the edit form edits. */
  startDay: z.string(),
  endDay: z.string(),
  status: z.enum(BATCH_ROW_STATUSES),
  isArchived: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  batchCode: z.string(),
  hr: z.array(batchHrUserSchema),
  counts: z.object({ interns: z.number(), teams: z.number() }),
});

export type BatchStaffView = z.infer<typeof batchStaffViewSchema>;

/** `GET /batch` payload for staff roles. */
export const batchesPageSchema = z.object({
  items: z.array(batchStaffViewSchema),
  meta: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
  code: z.string().nullish(),
});

export type BatchesPage = z.infer<typeof batchesPageSchema>;

/** Member of a team as returned by `teamInclude` (only what the UI shows). */
export const batchTeamUserSchema = z.object({
  id: z.string().min(1),
  username: z.string(),
  email: z.string(),
});
export type BatchTeamUser = z.infer<typeof batchTeamUserSchema>;

/** One row of `GET /teams?batchId=` (only what the details view shows). */
export const batchTeamSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  gpm: batchTeamUserSchema.nullable(),
  groupManagers: z.array(batchTeamUserSchema),
  interns: z.array(batchTeamUserSchema),
  _count: z.object({ interns: z.number(), tasks: z.number() }),
});

export type BatchTeam = z.infer<typeof batchTeamSchema>;

export const batchTeamsResponseSchema = z.object({
  teams: z.array(batchTeamSchema),
  pagination: z.object({
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    totalPages: z.number(),
  }),
});

export type BatchTeamsResponse = z.infer<typeof batchTeamsResponseSchema>;

/* ------------------------------------------------------------------ */
/* Batch interns (mirror GET /batch/:batchId/interns)                   */
/* ------------------------------------------------------------------ */

/** One team an intern belongs to — empty while the intern is unplaced. */
export const batchInternTeamSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
});

export type BatchInternTeam = z.infer<typeof batchInternTeamSchema>;

/**
 * Every user linked to a batch, whether or not they have been placed in a
 * team — the source the details view lists interns from.
 */
export const batchInternSchema = z.object({
  id: z.string().min(1),
  username: z.string(),
  email: z.string(),
  teams: z.array(batchInternTeamSchema),
});

export type BatchIntern = z.infer<typeof batchInternSchema>;

export const batchInternsResponseSchema = z.object({
  interns: z.array(batchInternSchema),
});

export type BatchInternsResponse = z.infer<typeof batchInternsResponseSchema>;

/* ------------------------------------------------------------------ */
/* Form validation (derived from the schemas above)                     */
/* ------------------------------------------------------------------ */

export interface BatchFormValues {
  name: string;
  startDate: string;
  endDate: string;
}

export type BatchFormField = keyof BatchFormValues;
export type BatchFormErrors = Partial<Record<BatchFormField, string>>;

const REQUIRED_FIELD_MESSAGES: Record<BatchFormField, string> = {
  name: 'Batch name is required.',
  startDate: 'Start date is required.',
  endDate: 'End date is required.',
};

/**
 * Validates the create/edit form and returns per-field messages keyed by
 * field. Empty values get an explicit "required" message; everything else
 * falls through to the mirrored backend schema, so the wording the user sees
 * is exactly what the server would have sent.
 */
export function validateBatchForm(values: BatchFormValues, mode: 'create' | 'edit'): BatchFormErrors {
  const errors: BatchFormErrors = {};

  for (const field of ['name', 'startDate', 'endDate'] as const) {
    if (!values[field].trim()) {
      errors[field] = REQUIRED_FIELD_MESSAGES[field];
    }
  }

  if (Object.keys(errors).length > 0) {
    return errors;
  }

  const schema = mode === 'create' ? createBatchSchema : updateBatchSchema;
  const result = schema.safeParse(values);

  if (result.success) {
    return errors;
  }

  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if ((field === 'name' || field === 'startDate' || field === 'endDate') && !errors[field]) {
      errors[field] = issue.message;
    }
  }

  return errors;
}
