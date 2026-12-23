import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosResponse } from 'axios';

/**
 * Unit tests for the batch service layer. `apiClient` is replaced wholesale so
 * no network is involved; each test asserts the exact endpoint, params/body
 * and — critically — that every response is parsed with the mirrored zod
 * schemas before it reaches a component.
 */

vi.mock('../api/apiClient', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

import { apiClient } from '../api/apiClient';
import {
  createBatch,
  deleteBatch,
  getBatchById,
  getBatchInterns,
  getBatchTeams,
  getBatches,
  restoreBatch,
  searchHrCandidates,
  setBatchHr,
  updateBatch,
} from './batch.service';
import type { ListBatchesParams } from '../types/batch.types';

const mockedGet = vi.mocked(apiClient.get);
const mockedPost = vi.mocked(apiClient.post);
const mockedPut = vi.mocked(apiClient.put);
const mockedPatch = vi.mocked(apiClient.patch);
const mockedDelete = vi.mocked(apiClient.delete);

/** Minimal AxiosResponse — the service only ever reads `.data`. */
const ok = (data: unknown): AxiosResponse => ({
  data,
  status: 200,
  statusText: 'OK',
  headers: {},
  config: {} as AxiosResponse['config'],
});

const batchRow = {
  id: 'batch-1',
  name: 'B2 (June 2026)',
  startDate: '2027-06-01T00:00:00.000Z',
  endDate: '2027-08-31T18:29:59.999Z',
  startDay: '2027-06-01',
  endDay: '2027-08-31',
  status: 'UPCOMING',
  isArchived: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  batchCode: 'IISPPR-ABCD1234',
  hr: [{ id: 'hr-1', username: 'rita', email: 'rita@example.com' }],
  counts: { interns: 12, teams: 3 },
};

const pageMeta = { page: 1, limit: 10, total: 1, totalPages: 1 };

const LIST_PARAMS: ListBatchesParams = {
  page: 1,
  limit: 10,
  archived: 'exclude',
  sortBy: 'startDate',
  order: 'desc',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getBatches', () => {
  it('GETs /batch with the validated params and signal, and parses the page', async () => {
    mockedGet.mockResolvedValue(ok({ data: { items: [batchRow], meta: pageMeta } }));

    const controller = new AbortController();
    const params: ListBatchesParams = { ...LIST_PARAMS, search: 'winter', status: 'upcoming' };
    const result = await getBatches(params, controller.signal);

    expect(mockedGet).toHaveBeenCalledWith('/batch', {
      params: { page: 1, limit: 10, search: 'winter', status: 'upcoming', archived: 'exclude', sortBy: 'startDate', order: 'desc' },
      signal: controller.signal,
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ id: 'batch-1', batchCode: 'IISPPR-ABCD1234', counts: { interns: 12, teams: 3 } });
    expect(result.meta).toEqual(pageMeta);
  });

  it('rejects out-of-range params before any request is made', async () => {
    await expect(getBatches({ ...LIST_PARAMS, limit: 0 })).rejects.toThrow();
    expect(mockedGet).not.toHaveBeenCalled();
  });

  it('fails loudly on a malformed payload instead of rendering undefined', async () => {
    mockedGet.mockResolvedValue(ok({ data: { items: [{ id: 'batch-1' }], meta: pageMeta } }));

    await expect(getBatches(LIST_PARAMS)).rejects.toThrow();
  });

  it('propagates structured API errors unchanged (401/403/409/500 branch upstream)', async () => {
    const err = { status: 403, message: 'You are not allowed to view batches.' };
    mockedGet.mockImplementation(() => Promise.reject(err));

    await expect(getBatches(LIST_PARAMS)).rejects.toBe(err);
  });
});

describe('getBatchById', () => {
  it('GETs /batch/:batchId and parses the staff view', async () => {
    mockedGet.mockResolvedValue(ok({ data: batchRow }));

    const result = await getBatchById('batch-1');

    expect(mockedGet).toHaveBeenCalledWith('/batch/batch-1', { signal: undefined });
    expect(result).toMatchObject({
      id: 'batch-1',
      startDay: '2027-06-01',
      endDay: '2027-08-31',
      status: 'UPCOMING',
      hr: [{ id: 'hr-1', username: 'rita', email: 'rita@example.com' }],
    });
  });

  it('URL-encodes the batch id', async () => {
    mockedGet.mockResolvedValue(ok({ data: batchRow }));

    await getBatchById('id with spaces/and?chars');

    expect(mockedGet).toHaveBeenCalledWith('/batch/id%20with%20spaces%2Fand%3Fchars', { signal: undefined });
  });

  it('rejects a payload missing the HR owners / counts the details page shows', async () => {
    mockedGet.mockResolvedValue(ok({ data: { ...batchRow, hr: undefined, counts: undefined } }));

    await expect(getBatchById('batch-1')).rejects.toThrow();
  });
});

describe('getBatchTeams', () => {
  it('GETs /teams filtered by batchId', async () => {
    mockedGet.mockResolvedValue(
      ok({
        data: {
          teams: [
            {
              id: 'team-1',
              name: 'Team Alpha',
              gpm: { id: 'gpm-1', username: 'greg', email: 'greg@example.com' },
              groupManagers: [{ id: 'gm-1', username: 'mia', email: 'mia@example.com' }],
              interns: [{ id: 'int-1', username: 'ian', email: 'ian@example.com' }],
              _count: { interns: 1, tasks: 4 },
            },
          ],
          pagination: { total: 1, page: 1, limit: 100, totalPages: 1 },
        },
      }),
    );

    const result = await getBatchTeams('batch-1');

    expect(mockedGet).toHaveBeenCalledWith('/teams', { params: { batchId: 'batch-1', limit: 100 }, signal: undefined });
    expect(result.teams).toHaveLength(1);
    expect(result.teams[0]).toMatchObject({ name: 'Team Alpha', _count: { interns: 1, tasks: 4 } });
  });
});

describe('getBatchInterns', () => {
  it('GETs /batch/:batchId/interns and parses the intern list', async () => {
    mockedGet.mockResolvedValue(
      ok({
        data: {
          interns: [
            { id: 'int-1', username: 'ian', email: 'ian@example.com', teams: [{ id: 'team-1', name: 'Team Alpha' }] },
            { id: 'int-2', username: 'sam', email: 'sam@example.com', teams: [] },
          ],
        },
      }),
    );

    const result = await getBatchInterns('batch-1');

    expect(mockedGet).toHaveBeenCalledWith('/batch/batch-1/interns', { signal: undefined });
    expect(result.interns).toHaveLength(2);
    // An intern without a team survives parsing with an empty team list —
    // that is exactly the case the endpoint exists for.
    expect(result.interns[1]).toMatchObject({ username: 'sam', teams: [] });
  });

  it('URL-encodes the batch id', async () => {
    mockedGet.mockResolvedValue(ok({ data: { interns: [] } }));

    await getBatchInterns('a/b c');

    expect(mockedGet).toHaveBeenCalledWith('/batch/a%2Fb%20c/interns', { signal: undefined });
  });

  it('fails loudly when the payload is not an intern list', async () => {
    mockedGet.mockResolvedValue(ok({ data: { interns: [{ id: 'int-1', username: 'ian' }] } }));

    await expect(getBatchInterns('batch-1')).rejects.toThrow();
    expect(mockedGet).toHaveBeenCalledTimes(1);
  });

  it('propagates a 403 unchanged (INTERN callers are rejected server-side)', async () => {
    mockedGet.mockRejectedValue(new Error('Request failed with status code 403'));

    await expect(getBatchInterns('batch-1')).rejects.toThrow('403');
  });
});

describe('createBatch', () => {
  it('POSTs the validated payload to /batch', async () => {
    mockedPost.mockResolvedValue(ok({ data: batchRow }));

    const result = await createBatch({ name: 'B2 (June 2026)', startDate: '2027-06-01', endDate: '2027-08-31' });

    expect(mockedPost).toHaveBeenCalledWith('/batch', {
      name: 'B2 (June 2026)',
      startDate: '2027-06-01',
      endDate: '2027-08-31',
    });
    expect(result.id).toBe('batch-1');
  });

  it('normalises the name before it leaves the client', async () => {
    mockedPost.mockResolvedValue(ok({ data: batchRow }));

    await createBatch({ name: 'B2  (June  2026)', startDate: '2027-06-01', endDate: '2027-08-31' });

    expect(mockedPost).toHaveBeenCalledWith('/batch', expect.objectContaining({ name: 'B2 (June 2026)' }));
  });

  it('never reaches the network with an invalid payload', async () => {
    await expect(createBatch({ name: 'A', startDate: '2027-06-01', endDate: '2027-08-31' })).rejects.toThrow();
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('never reaches the network when end < start', async () => {
    await expect(createBatch({ name: 'B2', startDate: '2027-06-01', endDate: '2027-05-01' })).rejects.toThrow();
    expect(mockedPost).not.toHaveBeenCalled();
  });
});

describe('updateBatch', () => {
  it('PATCHes only the provided fields', async () => {
    mockedPatch.mockResolvedValue(ok({ data: batchRow }));

    await updateBatch('batch-1', { name: 'Renamed batch' });

    expect(mockedPatch).toHaveBeenCalledWith('/batch/batch-1', { name: 'Renamed batch' });
  });

  it('rejects an empty PATCH (mirrors the backend refine)', async () => {
    await expect(updateBatch('batch-1', {})).rejects.toThrow();
    expect(mockedPatch).not.toHaveBeenCalled();
  });

  it('rejects an inconsistent date range on edit', async () => {
    await expect(updateBatch('batch-1', { startDate: '2027-06-01', endDate: '2027-05-01' })).rejects.toThrow();
    expect(mockedPatch).not.toHaveBeenCalled();
  });
});

describe('deleteBatch / restoreBatch', () => {
  it('DELETEs /batch/:batchId (server archives — soft delete)', async () => {
    mockedDelete.mockResolvedValue(ok({ data: { ...batchRow, isArchived: true } }));

    const result = await deleteBatch('batch-1');

    expect(mockedDelete).toHaveBeenCalledWith('/batch/batch-1');
    expect(result.isArchived).toBe(true);
  });

  it('POSTs /batch/:batchId/restore', async () => {
    mockedPost.mockResolvedValue(ok({ data: { ...batchRow, isArchived: false } }));

    const result = await restoreBatch('batch-1');

    expect(mockedPost).toHaveBeenCalledWith('/batch/batch-1/restore');
    expect(result.isArchived).toBe(false);
  });

  it('surfaces a 409 conflict from the server unchanged', async () => {
    const err = { status: 409, message: 'Batch is already archived.' };
    mockedDelete.mockImplementation(() => Promise.reject(err));

    await expect(deleteBatch('batch-1')).rejects.toBe(err);
  });

  it('fails loudly when the delete response is not a batch', async () => {
    mockedDelete.mockResolvedValue(ok({ data: { deleted: true } }));

    await expect(deleteBatch('batch-1')).rejects.toThrow();
  });
});

describe('searchHrCandidates', () => {
  const candidate = { id: 'hr-2', username: 'ravi', email: 'ravi@example.com' };

  it('GETs /batch/hr-candidates with the trimmed search, limit and signal', async () => {
    mockedGet.mockResolvedValue(ok({ data: { users: [candidate] } }));

    const controller = new AbortController();
    const result = await searchHrCandidates('  ravi  ', controller.signal);

    expect(mockedGet).toHaveBeenCalledWith('/batch/hr-candidates', {
      params: { search: 'ravi', limit: 10 },
      signal: controller.signal,
    });
    expect(result.users).toEqual([candidate]);
  });

  it('omits the search entirely when the query is blank (browse mode)', async () => {
    mockedGet.mockResolvedValue(ok({ data: { users: [] } }));

    await searchHrCandidates('   ');

    expect(mockedGet).toHaveBeenCalledWith('/batch/hr-candidates', {
      params: { limit: 10 },
      signal: undefined,
    });
  });

  it('rejects an oversized search before any request is made', async () => {
    await expect(searchHrCandidates('x'.repeat(101))).rejects.toThrow();
    expect(mockedGet).not.toHaveBeenCalled();
  });

  it('fails loudly when the payload is not a candidate list', async () => {
    mockedGet.mockResolvedValue(ok({ data: { users: [{ id: 'hr-1' }] } }));

    await expect(searchHrCandidates('rita')).rejects.toThrow();
  });

  it('propagates a 403 unchanged (INTERN callers are rejected server-side)', async () => {
    const err = { status: 403, message: 'You do not have permission to perform this action.' };
    mockedGet.mockImplementation(() => Promise.reject(err));

    await expect(searchHrCandidates('rita')).rejects.toBe(err);
  });
});

describe('setBatchHr', () => {
  const HR_A = '11111111-1111-4111-8111-111111111111';
  const HR_B = '22222222-2222-4222-8222-222222222222';

  it('PUTs the full owner set to /batch/:batchId/hr and parses the staff view', async () => {
    mockedPut.mockResolvedValue(ok({ data: { ...batchRow, hr: [{ id: 'hr-1', username: 'rita', email: 'rita@example.com' }] } }));

    const result = await setBatchHr('batch-1', { hrIds: [HR_A] });

    expect(mockedPut).toHaveBeenCalledWith('/batch/batch-1/hr', { hrIds: [HR_A] });
    expect(result.hr).toHaveLength(1);
  });

  it('accepts an empty set — the server clears every owner', async () => {
    mockedPut.mockResolvedValue(ok({ data: { ...batchRow, hr: [] } }));

    const result = await setBatchHr('batch-1', { hrIds: [] });

    expect(mockedPut).toHaveBeenCalledWith('/batch/batch-1/hr', { hrIds: [] });
    expect(result.hr).toEqual([]);
  });

  it('sends the ids in selection order (the server re-sorts for display)', async () => {
    mockedPut.mockResolvedValue(ok({ data: batchRow }));

    await setBatchHr('batch-1', { hrIds: [HR_B, HR_A] });

    expect(mockedPut).toHaveBeenCalledWith('/batch/batch-1/hr', { hrIds: [HR_B, HR_A] });
  });

  it('never reaches the network with more than 20 owners', async () => {
    const hrIds = Array.from({ length: 21 }, (_, i) => `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`);

    await expect(setBatchHr('batch-1', { hrIds })).rejects.toThrow();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it('never reaches the network with duplicate owners', async () => {
    await expect(setBatchHr('batch-1', { hrIds: [HR_A, HR_A] })).rejects.toThrow();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it('never reaches the network with a non-UUID id (mirrors the backend)', async () => {
    await expect(setBatchHr('batch-1', { hrIds: ['not-a-uuid'] })).rejects.toThrow();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it('surfaces a 409 archived conflict unchanged', async () => {
    const err = { status: 409, message: 'Archived batches cannot be edited. Restore the batch first.' };
    mockedPut.mockImplementation(() => Promise.reject(err));

    await expect(setBatchHr('batch-1', { hrIds: [] })).rejects.toBe(err);
  });

  it('surfaces the 400 for a non-HR id unchanged', async () => {
    const err = { status: 400, message: 'Every hrId must belong to an active HR user.' };
    mockedPut.mockImplementation(() => Promise.reject(err));

    await expect(setBatchHr('batch-1', { hrIds: ['00000000-0000-4000-8000-000000000001'] })).rejects.toBe(err);
  });

  it('fails loudly when the response is not a batch', async () => {
    mockedPut.mockResolvedValue(ok({ data: { ok: true } }));

    await expect(setBatchHr('batch-1', { hrIds: [] })).rejects.toThrow();
  });
});
