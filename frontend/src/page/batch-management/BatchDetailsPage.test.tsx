import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

/**
 * Behaviour of the batch details page: renders only what the backend
 * actually exposes (staff view + teams + the full intern list), deep-link
 * back-navigation, the 404 / 500 states and the edit flow that reloads the
 * write's result.
 */

vi.mock('../../services/batch.service', () => ({
  getBatchById: vi.fn(),
  getBatchTeams: vi.fn(),
  getBatchInterns: vi.fn(),
  updateBatch: vi.fn(),
  createBatch: vi.fn(),
  deleteBatch: vi.fn(),
  restoreBatch: vi.fn(),
  setBatchHr: vi.fn(),
  searchHrCandidates: vi.fn(),
}));

import BatchDetailsPage from './BatchDetailsPage';
import { ToastProvider } from '../../context/ToastContext';
import {
  getBatchById,
  getBatchInterns,
  getBatchTeams,
  searchHrCandidates,
  setBatchHr,
  updateBatch,
} from '../../services/batch.service';
import { useAuthStore } from '../../store/auth.store';
import type { BatchInternsResponse, BatchStaffView, BatchTeamsResponse } from '../../types/batch.types';

const mockedGetBatchById = vi.mocked(getBatchById);
const mockedGetBatchTeams = vi.mocked(getBatchTeams);
const mockedGetBatchInterns = vi.mocked(getBatchInterns);
const mockedUpdateBatch = vi.mocked(updateBatch);
const mockedSetBatchHr = vi.mocked(setBatchHr);
const mockedSearchHrCandidates = vi.mocked(searchHrCandidates);

const batch: BatchStaffView = {
  id: 'batch-1',
  name: 'B2 (June 2026)',
  startDate: '2027-06-01T00:00:00.000Z',
  endDate: '2027-08-31T18:29:59.999Z',
  startDay: '2027-06-01',
  endDay: '2027-08-31',
  status: 'UPCOMING',
  isArchived: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-05T09:30:00.000Z',
  batchCode: 'IISPPR-ABCD1234',
  hr: [
    { id: 'hr-1', username: 'rita', email: 'rita@example.com' },
    { id: 'hr-2', username: 'ravi', email: 'ravi@example.com' },
  ],
  counts: { interns: 3, teams: 2 },
};

const teams: BatchTeamsResponse = {
  teams: [
    {
      id: 'team-1',
      name: 'Team Alpha',
      gpm: { id: 'gpm-1', username: 'greg', email: 'greg@example.com' },
      groupManagers: [{ id: 'gm-1', username: 'mia', email: 'mia@example.com' }],
      interns: [
        { id: 'int-1', username: 'ian', email: 'ian@example.com' },
        { id: 'int-2', username: 'ivy', email: 'ivy@example.com' },
      ],
      _count: { interns: 2, tasks: 5 },
    },
  ],
  pagination: { total: 2, page: 1, limit: 100, totalPages: 1 },
};

// Two interns placed in a team plus one who is not — the endpoint's whole
// reason to exist is that the third one never appears in `teams`.
const interns: BatchInternsResponse = {
  interns: [
    { id: 'int-1', username: 'ian', email: 'ian@example.com', teams: [{ id: 'team-1', name: 'Team Alpha' }] },
    { id: 'int-2', username: 'ivy', email: 'ivy@example.com', teams: [{ id: 'team-1', name: 'Team Alpha' }] },
    { id: 'int-3', username: 'sam', email: 'sam@example.com', teams: [] },
  ],
};

const renderDetails = () =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/batches/batch-1']}>
        <Routes>
          <Route path="/batches" element={<div>batch directory</div>} />
          <Route path="/batches/:batchId" element={<BatchDetailsPage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetBatchById.mockResolvedValue(batch);
  mockedGetBatchTeams.mockResolvedValue(teams);
  mockedGetBatchInterns.mockResolvedValue(interns);
  mockedSearchHrCandidates.mockResolvedValue({ users: [] });
  mockedSetBatchHr.mockResolvedValue(batch);
  // The intern cards link to the ADMIN-only user page only for admins.
  useAuthStore.setState({ user: null });
});

afterEach(() => cleanup());

describe('BatchDetailsPage — rendering', () => {
  it('shows the staff view and the teams the backend exposes', async () => {
    renderDetails();

    expect(await screen.findByRole('heading', { name: 'B2 (June 2026)' })).toBeTruthy();
    // Code, owners and counts — every real field, nothing invented.
    expect(screen.getAllByText('IISPPR-ABCD1234').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/rita, ravi/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Team Alpha').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ian, ivy/).length).toBeGreaterThan(0);
    expect(mockedGetBatchById).toHaveBeenCalledWith('batch-1', expect.anything());
    expect(mockedGetBatchTeams).toHaveBeenCalledWith('batch-1', expect.anything());
  });

  it('goes back to the directory on a direct landing (no history)', async () => {
    renderDetails();
    await screen.findByRole('heading', { name: 'B2 (June 2026)' });

    fireEvent.click(screen.getByRole('button', { name: 'Back to batches' }));

    expect(await screen.findByText('batch directory')).toBeTruthy();
  });

  it('reloads after a successful edit', async () => {
    mockedUpdateBatch.mockResolvedValue({ ...batch, name: 'B2 renamed' });
    // The reload must show the write's result, so the second fetch returns
    // the renamed row the way the real server would.
    mockedGetBatchById
      .mockResolvedValueOnce(batch)
      .mockResolvedValue({ ...batch, name: 'B2 renamed' });
    renderDetails();
    await screen.findByRole('heading', { name: 'B2 (June 2026)' });

    fireEvent.click(screen.getByRole('button', { name: 'Edit batch' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Batch name'), { target: { value: 'B2 renamed' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(mockedUpdateBatch).toHaveBeenCalledWith('batch-1', { name: 'B2 renamed' }));
    // The write's result is re-fetched so header, schedule and teams agree.
    await waitFor(() => expect(mockedGetBatchById).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('heading', { name: 'B2 renamed' })).toBeTruthy();
    expect(await screen.findByText(/was updated/)).toBeTruthy();
  });
});

describe('BatchDetailsPage — error states', () => {
  it('shows a dedicated not-found state for 404 without a retry', async () => {
    mockedGetBatchById.mockImplementation(() => Promise.reject({ status: 404, message: 'Batch not found.' }));
    mockedGetBatchTeams.mockImplementation(() => Promise.reject({ status: 404, message: 'Batch not found.' }));
    renderDetails();

    expect(await screen.findByText('Batch not found')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    // Header and error state both offer the way back.
    expect(screen.getAllByRole('button', { name: 'Back to batches' }).length).toBeGreaterThan(0);
  });

  it('offers a working retry for a 500', async () => {
    mockedGetBatchById.mockImplementationOnce(() => Promise.reject({ status: 500, message: 'Boom.' }));
    mockedGetBatchTeams.mockImplementationOnce(() => Promise.reject({ status: 500, message: 'Boom.' }));
    renderDetails();

    expect(await screen.findByText(/Couldn.t load this batch/)).toBeTruthy();
    expect(screen.getByText('Boom.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'B2 (June 2026)' })).toBeTruthy();
    expect(mockedGetBatchById).toHaveBeenCalledTimes(2);
  });

  it('stays on the error state when the session is gone (401)', async () => {
    mockedGetBatchById.mockImplementation(() =>
      Promise.reject({ status: 401, message: 'Authentication required.' }),
    );
    mockedGetBatchTeams.mockImplementation(() =>
      Promise.reject({ status: 401, message: 'Authentication required.' }),
    );
    renderDetails();

    expect(await screen.findByText('Authentication required.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'B2 (June 2026)' })).toBeNull();
  });
});

describe('BatchDetailsPage — HR owners', () => {
  const candidate = { id: 'hr-3', username: 'meera', email: 'meera@example.com' };

  it('assigns owners through the API and reloads the batch', async () => {
    mockedSearchHrCandidates.mockResolvedValue({ users: [candidate] });
    mockedSetBatchHr.mockResolvedValue({ ...batch, hr: [...batch.hr, candidate] });
    mockedGetBatchById
      .mockResolvedValueOnce(batch)
      .mockResolvedValue({ ...batch, hr: [...batch.hr, candidate] });

    renderDetails();
    await screen.findByRole('heading', { name: 'B2 (June 2026)' });

    fireEvent.click(screen.getByRole('button', { name: 'Manage HR' }));
    const dialog = await screen.findByRole('dialog');
    // Current owners are preselected; candidates come from the search API.
    expect(within(dialog).getByText('rita')).toBeTruthy();
    expect(await within(dialog).findByRole('button', { name: /meera/ })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: /meera/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save owners' }));

    // Full replacement: every selected id is sent, nothing dropped.
    await waitFor(() =>
      expect(mockedSetBatchHr).toHaveBeenCalledWith('batch-1', { hrIds: ['hr-1', 'hr-2', 'hr-3'] }),
    );
    expect(await screen.findByText(/HR owners were updated/)).toBeTruthy();
    // The write's result is re-fetched so the tile and table agree.
    await waitFor(() => expect(mockedGetBatchById).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the dialog open and shows the message when the server rejects', async () => {
    mockedSearchHrCandidates.mockResolvedValue({ users: [candidate] });
    mockedSetBatchHr.mockRejectedValue({
      status: 409,
      message: 'Archived batches cannot be edited. Restore the batch first.',
    });

    renderDetails();
    await screen.findByRole('heading', { name: 'B2 (June 2026)' });

    fireEvent.click(screen.getByRole('button', { name: 'Manage HR' }));
    const dialog = await screen.findByRole('dialog');

    // Removing an owner makes the form dirty, so save becomes available.
    fireEvent.click(within(dialog).getByLabelText('Remove rita'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save owners' }));

    expect(await within(dialog).findByRole('alert')).toHaveProperty(
      'textContent',
      'Archived batches cannot be edited. Restore the batch first.',
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(mockedGetBatchById).toHaveBeenCalledTimes(1);
  });

  it('hides the manage action for an archived batch', async () => {
    mockedGetBatchById.mockResolvedValue({ ...batch, isArchived: true });
    renderDetails();

    await screen.findByRole('heading', { name: 'B2 (June 2026)' });
    expect(screen.queryByRole('button', { name: 'Manage HR' })).toBeNull();
    // The details still show who owns it, they just cannot be changed.
    expect(screen.getAllByText(/rita, ravi/).length).toBeGreaterThan(0);
  });
});

describe('BatchDetailsPage — intern details', () => {
  it('lists every intern with email and team, including ones without a team', async () => {
    renderDetails();

    await screen.findByRole('heading', { name: 'B2 (June 2026)' });

    // Real details from GET /batch/:batchId/interns — username, email, team.
    expect(await screen.findByText('ian@example.com')).toBeTruthy();
    expect(screen.getByText('ivy@example.com')).toBeTruthy();
    // The point of the endpoint: an unplaced intern is listed by name too.
    expect(screen.getByText('sam@example.com')).toBeTruthy();
    expect(screen.getAllByText('Team Alpha').length).toBeGreaterThan(0);
    expect(screen.getByText('No team yet')).toBeTruthy();

    // The unplaced intern is stated in the count, never hidden behind it.
    expect(screen.getByText('3 in this batch — 1 not yet assigned to a team.')).toBeTruthy();
    expect(mockedGetBatchInterns).toHaveBeenCalledWith('batch-1', expect.anything());
  });

  it('shows the plain empty state when the batch has no interns at all', async () => {
    mockedGetBatchInterns.mockResolvedValue({ interns: [] });
    mockedGetBatchById.mockResolvedValue({ ...batch, counts: { interns: 0, teams: 0 } });

    renderDetails();
    await screen.findByRole('heading', { name: 'B2 (June 2026)' });

    expect(await screen.findByText('0 interns in this batch.')).toBeTruthy();
    expect(screen.getByText('Interns added to this batch will appear here.')).toBeTruthy();
    expect(screen.queryByText(/not yet assigned/)).toBeNull();
  });

  it('links each intern to the full user record for admins', async () => {
    useAuthStore.setState({
      user: {
        id: 'admin-1',
        email: 'admin@example.com',
        username: 'boss',
        role: 'ADMIN',
        isEmailVerified: true,
        verificationStatus: 'APPROVED',
      },
    });

    renderDetails();
    await screen.findByRole('heading', { name: 'B2 (June 2026)' });

    const link = await screen.findByRole('link', { name: 'View details of sam' });
    expect(link.getAttribute('href')).toBe('/admin/users/int-3');
  });

  it('keeps plain cards for HR — the user record page is admin-only', async () => {
    useAuthStore.setState({
      user: {
        id: 'hr-9',
        email: 'hr@example.com',
        username: 'rita',
        role: 'HR',
        isEmailVerified: true,
        verificationStatus: 'APPROVED',
      },
    });

    renderDetails();
    await screen.findByRole('heading', { name: 'B2 (June 2026)' });

    // Details are still fully visible, they just cannot be clicked through.
    expect(await screen.findByText('sam@example.com')).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
});
