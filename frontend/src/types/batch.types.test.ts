import { describe, expect, it } from 'vitest';

import { batchSearchStateSchema, createBatchSchema, validateBatchForm } from './batch.types';

/**
 * Contract tests for the client-side batch form rules. Every message asserted
 * here is the exact string `backend/src/validators/batch.validator.ts` (or
 * `backend/src/utils/date.ts`) would send, so the form can never promise
 * something the server disagrees with.
 */

const VALID = {
  name: 'B2 (June 2026)',
  startDate: '2027-06-01',
  endDate: '2027-08-31',
};

describe('validateBatchForm — create mode', () => {
  it('accepts a valid create form', () => {
    expect(validateBatchForm(VALID, 'create')).toEqual({});
  });

  it('collapses inner whitespace the way the backend transform does', () => {
    const parsed = createBatchSchema.parse({ ...VALID, name: 'B2  (June  2026)' });
    expect(parsed.name).toBe('B2 (June 2026)');
    expect(validateBatchForm({ ...VALID, name: 'B2  (June  2026)' }, 'create')).toEqual({});
  });

  it('reports every empty field as required', () => {
    expect(validateBatchForm({ name: '', startDate: '', endDate: '' }, 'create')).toEqual({
      name: 'Batch name is required.',
      startDate: 'Start date is required.',
      endDate: 'End date is required.',
    });
  });

  it('rejects a name shorter than the backend minimum', () => {
    const errors = validateBatchForm({ ...VALID, name: 'A' }, 'create');
    expect(errors.name).toBe('Batch name must be at least 2 characters.');
  });

  it('rejects a name longer than the backend maximum', () => {
    const errors = validateBatchForm({ ...VALID, name: 'x'.repeat(101) }, 'create');
    expect(errors.name).toBe('Batch name must be at most 100 characters.');
  });

  it('rejects a name with unsupported characters', () => {
    const errors = validateBatchForm({ ...VALID, name: '!batch' }, 'create');
    expect(errors.name).toBe('Batch name contains unsupported characters.');
  });

  it('rejects an impossible calendar date', () => {
    const errors = validateBatchForm({ ...VALID, startDate: '2027-02-31' }, 'create');
    expect(errors.startDate).toBe('startDate must be a valid date in YYYY-MM-DD format.');
  });

  it('rejects an end date earlier than the start date (BAT-03)', () => {
    const errors = validateBatchForm({ ...VALID, startDate: '2027-06-01', endDate: '2027-05-31' }, 'create');
    expect(errors.endDate).toBe('End date cannot be earlier than the start date.');
  });

  it('rejects a range longer than the 366-day bound', () => {
    const errors = validateBatchForm({ ...VALID, startDate: '2027-01-01', endDate: '2028-06-01' }, 'create');
    expect(errors.endDate).toBe('A batch cannot run longer than 366 days.');
  });

  it('rejects an end date already in the past', () => {
    const errors = validateBatchForm({ name: 'Old batch', startDate: '2020-01-01', endDate: '2020-06-30' }, 'create');
    expect(errors.endDate).toBe('End date cannot be in the past.');
  });

  it('reports only the first failing rule per field', () => {
    // End date before start AND in the past: range is checked first, exactly
    // like the backend's sequential checks.
    const errors = validateBatchForm({ ...VALID, startDate: '2020-06-01', endDate: '2020-05-01' }, 'create');
    expect(errors.endDate).toBe('End date cannot be earlier than the start date.');
  });
});

describe('validateBatchForm — edit mode', () => {
  it('accepts a past schedule (PATCH has no past-date rule)', () => {
    expect(validateBatchForm({ name: 'Old batch', startDate: '2020-01-01', endDate: '2020-06-30' }, 'edit')).toEqual(
      {},
    );
  });

  it('still enforces start ≤ end on edit', () => {
    const errors = validateBatchForm({ name: 'Old batch', startDate: '2020-06-01', endDate: '2020-05-31' }, 'edit');
    expect(errors.endDate).toBe('End date cannot be earlier than the start date.');
  });

  it('reports an empty name as required', () => {
    const errors = validateBatchForm({ ...VALID, name: '   ' }, 'edit');
    expect(errors.name).toBe('Batch name is required.');
  });
});

describe('batchSearchStateSchema — URL state', () => {
  it('keeps valid values untouched', () => {
    expect(
      batchSearchStateSchema.parse({ page: 3, q: 'winter', status: 'ongoing', sort: 'name-asc', archived: 'only' }),
    ).toEqual({ page: 3, q: 'winter', status: 'ongoing', sort: 'name-asc', archived: 'only' });
  });

  it('falls back per field when a URL carries garbage', () => {
    expect(
      batchSearchStateSchema.parse({ page: -3, q: '', status: 'bogus', sort: 'bogus', archived: 'bogus' }),
    ).toEqual({ page: 1, q: '', status: 'all', sort: 'start-desc', archived: 'exclude' });
  });
});
