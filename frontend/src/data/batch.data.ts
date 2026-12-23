import type { BadgeTone } from '../component/ui/Badge';
import { format, parse } from 'date-fns';
import type {
  ArchiveFilter,
  BatchRowStatus,
  BatchSortField,
  BatchSortKey,
  BatchStatusUiFilter,
  SortOrder,
} from '../types/batch.types';

/**
 * Static presentation data for the batch surface: labels, tone mappings and
 * dropdown options. Mirrors `data/admin.data.ts` — label maps stay out of
 * components, and the UI sort keys map onto the API's `sortBy`/`order` pair
 * in exactly one place.
 */

/* ------------------------------------------------------------------ */
/* Row status                                                          */
/* ------------------------------------------------------------------ */

export const BATCH_STATUS_LABELS: Record<BatchRowStatus, string> = {
  UPCOMING: 'Upcoming',
  ONGOING: 'Ongoing',
  COMPLETED: 'Completed',
};

export const BATCH_STATUS_TONES: Record<BatchRowStatus, BadgeTone> = {
  UPCOMING: 'brand',
  ONGOING: 'ok',
  COMPLETED: 'neutral',
};

/* ------------------------------------------------------------------ */
/* Toolbar filters                                                     */
/* ------------------------------------------------------------------ */

export const BATCH_STATUS_FILTER_OPTIONS: ReadonlyArray<{
  value: BatchStatusUiFilter;
  label: string;
}> = [
  { value: 'all', label: 'All statuses' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'completed', label: 'Completed' },
];

/** Admin-only `archived` filter (the server ignores it for every other role). */
export const ARCHIVE_FILTER_OPTIONS: ReadonlyArray<{ value: ArchiveFilter; label: string }> = [
  { value: 'exclude', label: 'Active only' },
  { value: 'include', label: 'All batches' },
  { value: 'only', label: 'Archived only' },
];

/* ------------------------------------------------------------------ */
/* Sorting                                                             */
/* ------------------------------------------------------------------ */

export const BATCH_SORT_OPTIONS: ReadonlyArray<{ value: BatchSortKey; label: string }> = [
  { value: 'start-desc', label: 'Start date — newest first' },
  { value: 'start-asc', label: 'Start date — oldest first' },
  { value: 'name-asc', label: 'Name A–Z' },
  { value: 'end-asc', label: 'End date — soonest first' },
];

/** Maps a UI sort key onto the `sortBy` / `order` pair the API accepts. */
export const BATCH_SORT_QUERY: Record<BatchSortKey, { sortBy: BatchSortField; order: SortOrder }> = {
  'start-desc': { sortBy: 'startDate', order: 'desc' },
  'start-asc': { sortBy: 'startDate', order: 'asc' },
  'name-asc': { sortBy: 'name', order: 'asc' },
  'end-asc': { sortBy: 'endDate', order: 'asc' },
};

/**
 * `16 Nov 2026` for a `YYYY-MM-DD` batch day.
 *
 * Parsed explicitly as a LOCAL calendar day — `new Date('2026-11-16')` would
 * be read as UTC midnight and shift back a day in western timezones.
 */
export const formatBatchDay = (day: string): string => {
  const parsed = parse(day, 'yyyy-MM-dd', new Date());
  return Number.isNaN(parsed.getTime()) ? '—' : format(parsed, 'dd MMM yyyy');
};
