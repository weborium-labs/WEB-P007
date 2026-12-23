import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// jsdom has no `window.matchMedia`, which the page reads at module scope —
// this side-effect import must come before the component module loads.
import './matchMedia.stub';

/**
 * The two layers of the HR verification flow:
 *
 *  - `/hr/verification` lists every batch the HR is assigned to (the server
 *    scopes `GET /batch` to owner-or-member for HR);
 *  - `/hr/verification/:batchId` opens that batch's queue.
 *
 * The tests drive the real components against mocked services: list → pick →
 * screen, deep links, the 404 a non-owned batch produces, and the way back.
 */

vi.mock('../../../services/verification.service', () => ({
  getBatchOverview: vi.fn(),
  getVerificationRequests: vi.fn(),
  getDocumentViewUrl: vi.fn(),
  submitDocumentDecision: vi.fn(),
}));

vi.mock('../../../services/batch.service', () => ({
  getBatches: vi.fn(),
}));

import HrVerification from './HrVerification';
import { ToastProvider } from '../../../context/ToastContext';
import { getBatchOverview, getVerificationRequests } from '../../../services/verification.service';
import type { BatchOverview, VerificationRequestsPage } from '../../../services/verification.service';
import { getBatches } from '../../../services/batch.service';
import type { BatchStaffView, BatchesPage } from '../../../types/batch.types';

const mockedGetBatches = vi.mocked(getBatches);
const mockedGetBatchOverview = vi.mocked(getBatchOverview);
const mockedGetVerificationRequests = vi.mocked(getVerificationRequests);

const winter: BatchStaffView = {
  id: 'batch-1',
  name: 'Winter 2027',
  startDate: '2027-01-04T00:00:00.000Z',
  endDate: '2027-03-31T18:29:59.999Z',
  startDay: '2027-01-04',
  endDay: '2027-03-31',
  status: 'UPCOMING',
  isArchived: false,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  batchCode: 'IISPPR-WIN2027',
  hr: [{ id: 'hr-1', username: 'rita', email: 'rita@example.com' }],
  counts: { interns: 8, teams: 2 },
};

const summer: BatchStaffView = {
  ...winter,
  id: 'batch-2',
  name: 'Summer 2026',
  startDate: '2026-06-01T00:00:00.000Z',
  endDate: '2026-08-31T18:29:59.999Z',
  startDay: '2026-06-01',
  endDay: '2026-08-31',
  status: 'COMPLETED',
  batchCode: 'IISPPR-SUM2026',
  counts: { interns: 5, teams: 1 },
};

const listPage: BatchesPage = {
  items: [winter, summer],
  meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
};

const overviewOf = (batch: BatchStaffView): BatchOverview => ({
  id: batch.id,
  name: batch.name,
  startDate: batch.startDate,
  endDate: batch.endDate,
  hr: batch.hr,
  counts: batch.counts,
});

const emptyQueue: VerificationRequestsPage = { total: 0, page: 1, limit: 5, data: [] };

const renderAt = (url: string) =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/hr/verification" element={<HrVerification />} />
          <Route path="/hr/verification/:batchId" element={<HrVerification />} />
          <Route path="/auth/login" element={<div>login page</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetBatches.mockResolvedValue(listPage);
  mockedGetBatchOverview.mockResolvedValue(overviewOf(winter));
  mockedGetVerificationRequests.mockResolvedValue(emptyQueue);
});

afterEach(() => cleanup());

describe('HrVerification — batch list layer', () => {
  it('lists the HR batches and opens the picked one', async () => {
    renderAt('/hr/verification');

    // The list arrives from GET /batch — scoped server-side to this HR.
    expect(await screen.findByRole('button', { name: /Winter 2027/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Summer 2026/ })).toBeTruthy();
    expect(mockedGetBatches).toHaveBeenCalledTimes(1);
    expect(mockedGetBatchOverview).not.toHaveBeenCalled();

    // Picking a batch opens its verification screen.
    fireEvent.click(screen.getByRole('button', { name: /Winter 2027/ }));

    expect(await screen.findByRole('heading', { name: 'Winter 2027' })).toBeTruthy();
    expect(mockedGetBatchOverview).toHaveBeenCalledWith('batch-1');
    await waitFor(() => expect(mockedGetVerificationRequests).toHaveBeenCalledWith('batch-1', 1, 5));
    expect(screen.getByText('No pending requests')).toBeTruthy();
    // The list layer is gone — one screen at a time.
    expect(screen.queryByRole('button', { name: /Summer 2026/ })).toBeNull();
  });

  it('explains a 404 and offers the way back to the list', async () => {
    mockedGetBatchOverview.mockRejectedValue({ status: 404, message: 'Batch not found.' });

    renderAt('/hr/verification/batch-x');

    expect(
      await screen.findByText('Batch not found — it may be archived, or you may not have access to it.'),
    ).toBeTruthy();
    // No queue request is fired for a batch that cannot be loaded.
    expect(mockedGetVerificationRequests).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'All batches' }));
    expect(await screen.findByRole('button', { name: /Winter 2027/ })).toBeTruthy();
  });

  it('reports a failed batch list without fabricating rows', async () => {
    mockedGetBatches.mockRejectedValue(new Error('network down'));

    renderAt('/hr/verification');

    expect(await screen.findByText('Failed to load your batches')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Winter 2027/ })).toBeNull();
    expect(mockedGetBatchOverview).not.toHaveBeenCalled();
  });
});

describe('HrVerification — batch screen layer', () => {
  it('opens a batch straight from a deep link, skipping the list', async () => {
    mockedGetBatchOverview.mockResolvedValue(overviewOf(summer));

    renderAt('/hr/verification/batch-2');

    expect(await screen.findByRole('heading', { name: 'Summer 2026' })).toBeTruthy();
    expect(mockedGetBatchOverview).toHaveBeenCalledWith('batch-2');
    await waitFor(() => expect(mockedGetVerificationRequests).toHaveBeenCalledWith('batch-2', 1, 5));
    // No list request: the id in the route already says which batch.
    expect(mockedGetBatches).not.toHaveBeenCalled();
  });

  it('returns to the list with the All batches control', async () => {
    renderAt('/hr/verification');
    fireEvent.click(await screen.findByRole('button', { name: /Winter 2027/ }));
    await screen.findByRole('heading', { name: 'Winter 2027' });

    fireEvent.click(screen.getByRole('button', { name: 'All batches' }));

    expect(await screen.findByRole('button', { name: /Summer 2026/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Winter 2027' })).toBeNull();
    // Back on the list layer — a fresh list fetch, no stale screen state.
    expect(mockedGetBatches).toHaveBeenCalledTimes(2);
  });

  it('shows the queue failure without losing the batch header', async () => {
    mockedGetVerificationRequests.mockRejectedValue(new Error('boom'));

    renderAt('/hr/verification/batch-1');

    expect(await screen.findByRole('heading', { name: 'Winter 2027' })).toBeTruthy();
    expect(await screen.findByText('Failed to load requests')).toBeTruthy();
  });

  it('never shows the previous batch’s queue after switching batches', async () => {
    // Each batch answers with its own header, so a mix-up would be visible.
    mockedGetBatchOverview.mockImplementation(async (id) => overviewOf(id === 'batch-2' ? summer : winter));
    mockedGetVerificationRequests
      .mockResolvedValueOnce({
        total: 1,
        page: 1,
        limit: 5,
        data: [{ id: 'u-1', name: 'ian', email: 'ian@example.com', documents: [] }],
      })
      .mockResolvedValue(emptyQueue);

    renderAt('/hr/verification/batch-1');
    expect(await screen.findByRole('heading', { name: 'Winter 2027' })).toBeTruthy();
    expect(await screen.findByText('ian')).toBeTruthy();

    // Winter → All batches → Summer: the queue must switch with the batch.
    fireEvent.click(screen.getByRole('button', { name: 'All batches' }));
    fireEvent.click(await screen.findByRole('button', { name: /Summer 2026/ }));

    expect(await screen.findByRole('heading', { name: 'Summer 2026' })).toBeTruthy();
    await waitFor(() => expect(mockedGetVerificationRequests).toHaveBeenLastCalledWith('batch-2', 1, 5));
    expect(screen.queryByText('ian')).toBeNull();
    expect(await screen.findByText('No pending requests')).toBeTruthy();
  });
});
