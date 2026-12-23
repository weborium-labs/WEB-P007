import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

/**
 * End-to-end (network-mocked) behaviour of the batch directory: list loading,
 * create, delete-with-confirmation, server-error retry and the debounced
 * search wiring — all against the real components, store and toast layer.
 */

vi.mock('../../services/batch.service', () => ({
  getBatches: vi.fn(),
  createBatch: vi.fn(),
  updateBatch: vi.fn(),
  deleteBatch: vi.fn(),
  restoreBatch: vi.fn(),
}));

import BatchManagementPage from './BatchManagementPage';
import { ToastProvider } from '../../context/ToastContext';
import { createBatch, deleteBatch, getBatches, restoreBatch, updateBatch } from '../../services/batch.service';
import type { BatchStaffView, BatchesPage } from '../../types/batch.types';

const mockedGetBatches = vi.mocked(getBatches);
const mockedCreateBatch = vi.mocked(createBatch);
const mockedDeleteBatch = vi.mocked(deleteBatch);

const batchRow: BatchStaffView = {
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

const page: BatchesPage = {
  items: [batchRow],
  meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
};

const renderPage = () =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/batches']}>
        <Routes>
          <Route path="/batches" element={<BatchManagementPage />} />
          <Route path="/batches/:batchId" element={<div>details page</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetBatches.mockResolvedValue(page);
});

afterEach(() => cleanup());

describe('BatchManagementPage — list', () => {
  it('loads the page and renders the batch row plus the result summary', async () => {
    renderPage();

    expect((await screen.findAllByText('B2 (June 2026)')).length).toBeGreaterThan(0);
    expect(screen.getByText('1 batch')).toBeTruthy();
    // The code renders in both the desktop table and the mobile cards.
    expect(screen.getAllByText('IISPPR-ABCD1234').length).toBeGreaterThan(0);
    expect(mockedGetBatches).toHaveBeenCalledTimes(1);
  });

  it('shows the server error with a working retry', async () => {
    mockedGetBatches.mockRejectedValueOnce({ status: 500, message: 'Something went wrong on the server.' });
    renderPage();

    expect(await screen.findByText(/Couldn.t load batches/)).toBeTruthy();
    expect(screen.getByText('Something went wrong on the server.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect((await screen.findAllByText('B2 (June 2026)')).length).toBeGreaterThan(0);
    expect(mockedGetBatches).toHaveBeenCalledTimes(2);
  });

  it('debounces the search box before hitting the API', async () => {
    renderPage();
    await screen.findAllByText('B2 (June 2026)');

    fireEvent.change(screen.getByLabelText('Search batches by name'), { target: { value: 'winter' } });

    // Nothing yet — the 400ms debounce has not elapsed.
    expect(mockedGetBatches).toHaveBeenCalledTimes(1);

    await waitFor(
      () => expect(mockedGetBatches).toHaveBeenCalledWith(expect.objectContaining({ search: 'winter' }), expect.anything()),
      { timeout: 2000 },
    );
  });
});

describe('BatchManagementPage — create', () => {
  it('opens the dialog, validates, submits and refreshes the list', async () => {
    mockedCreateBatch.mockResolvedValue(batchRow);
    renderPage();
    await screen.findAllByText('B2 (June 2026)');

    fireEvent.click(screen.getByRole('button', { name: 'Create batch' }));
    const dialog = await screen.findByRole('dialog');

    // Empty submit → required messages, no network call.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create batch' }));
    expect(within(dialog).getByText('Batch name is required.')).toBeTruthy();
    expect(mockedCreateBatch).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Batch name'), { target: { value: 'B3 (Dec 2027)' } });
    fireEvent.change(within(dialog).getByLabelText('Start date'), { target: { value: '2027-12-01' } });
    fireEvent.change(within(dialog).getByLabelText('End date'), { target: { value: '2028-02-29' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create batch' }));

    await waitFor(() =>
      expect(mockedCreateBatch).toHaveBeenCalledWith({
        name: 'B3 (Dec 2027)',
        startDate: '2027-12-01',
        endDate: '2028-02-29',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(mockedGetBatches).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/is ready to use/)).toBeTruthy();
  });

  it('keeps the dialog open with an inline message when the server answers 409', async () => {
    mockedCreateBatch.mockImplementation(() => Promise.reject({ status: 409, message: 'A batch with this name already exists.' }));
    renderPage();
    await screen.findAllByText('B2 (June 2026)');

    fireEvent.click(screen.getByRole('button', { name: 'Create batch' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Batch name'), { target: { value: 'B2 (June 2026)' } });
    fireEvent.change(within(dialog).getByLabelText('Start date'), { target: { value: '2027-12-01' } });
    fireEvent.change(within(dialog).getByLabelText('End date'), { target: { value: '2028-02-29' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create batch' }));

    expect(await within(dialog).findByText('A batch with this name already exists.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(mockedGetBatches).toHaveBeenCalledTimes(1);
  });
});

describe('BatchManagementPage — delete (archive)', () => {
  it('requires confirmation, calls the API and refreshes', async () => {
    mockedDeleteBatch.mockResolvedValue({ ...batchRow, isArchived: true });
    renderPage();
    await screen.findAllByText('B2 (June 2026)');

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);

    // Confirmation states the real (archive) semantics before anything happens.
    const alertdialog = await screen.findByRole('alertdialog');
    expect(within(alertdialog).getByText(/archived and removed from active lists/)).toBeTruthy();
    expect(mockedDeleteBatch).not.toHaveBeenCalled();

    fireEvent.click(within(alertdialog).getByRole('button', { name: 'Delete batch' }));

    await waitFor(() => expect(mockedDeleteBatch).toHaveBeenCalledWith('batch-1'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(mockedGetBatches).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/was archived and removed from active lists/)).toBeTruthy();
  });

  it('keeps the dialog open and toasts when delete fails with 409', async () => {
    mockedDeleteBatch.mockImplementation(() => Promise.reject({ status: 409, message: 'Batch is already archived.' }));
    renderPage();
    await screen.findAllByText('B2 (June 2026)');

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    const alertdialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(alertdialog).getByRole('button', { name: 'Delete batch' }));

    expect(await screen.findByText('Batch is already archived.')).toBeTruthy();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(mockedGetBatches).toHaveBeenCalledTimes(1);
  });

  it('drops a row that vanished elsewhere (404) and refreshes', async () => {
    mockedDeleteBatch.mockImplementation(() => Promise.reject({ status: 404, message: 'Batch not found.' }));
    renderPage();
    await screen.findAllByText('B2 (June 2026)');

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    const alertdialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(alertdialog).getByRole('button', { name: 'Delete batch' }));

    expect(await screen.findByText('Batch not found.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(mockedGetBatches).toHaveBeenCalledTimes(2));
  });
});

describe('BatchManagementPage — guards', () => {
  it('never issues a network call when the list parameters are invalid', async () => {
    // A URL with page=0 is coerced back to page 1 by the search-state schema,
    // so the request that leaves is always valid.
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/batches?page=0&status=bogus&sort=hack']}>
          <Routes>
            <Route path="/batches" element={<BatchManagementPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(mockedGetBatches).toHaveBeenCalledTimes(1));
    const [params] = mockedGetBatches.mock.calls[0];
    expect(params.page).toBeGreaterThanOrEqual(1);
    expect(['upcoming', 'ongoing', 'completed', undefined]).toContain(params.status);
    expect(mockedCreateBatch).not.toHaveBeenCalled();
    expect(mockedDeleteBatch).not.toHaveBeenCalled();
    expect(vi.mocked(restoreBatch)).not.toHaveBeenCalled();
    expect(vi.mocked(updateBatch)).not.toHaveBeenCalled();
  });
});

describe('BatchManagementPage — search box ↔ URL sync', () => {
  const DEBOUNCE_MS = 400;

  /** Runs `steps` debounce windows and flushes the fetch each one triggers. */
  const tick = async (steps = 1) => {
    for (let i = 0; i < steps; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
      });
      await act(async () => {});
    }
  };

  it('settles after the search box is cleared instead of looping', async () => {
    vi.useFakeTimers();
    try {
      renderPage();
      await act(async () => {});
      expect(mockedGetBatches).toHaveBeenCalledTimes(1);

      const box = screen.getByLabelText('Search batches by name') as HTMLInputElement;

      // Type a query and let the debounce push it into the URL.
      fireEvent.change(box, { target: { value: 'winter' } });
      await tick(2);
      expect(mockedGetBatches).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'winter' }),
        expect.anything(),
      );

      // Press the cross — the trigger of the `/admin/users` loop defect,
      // which this page copied the sync logic from.
      fireEvent.click(screen.getByLabelText('Clear search'));
      await tick(2);

      const settledCalls = mockedGetBatches.mock.calls.length;
      expect(box).toHaveProperty('value', '');
      expect(mockedGetBatches).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: undefined }),
        expect.anything(),
      );

      // Six more debounce windows: a loop keeps refiring — and keeps querying
      // the database — long after the user has let go.
      await tick(6);

      expect(mockedGetBatches).toHaveBeenCalledTimes(settledCalls);
      expect(box).toHaveProperty('value', '');
    } finally {
      vi.useRealTimers();
    }
  });
});
