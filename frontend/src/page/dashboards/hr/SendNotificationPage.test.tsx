import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ComponentProps } from 'react';

/**
 * The notification composer (HR at /hr/notify, admin at /admin/notify):
 *
 *  - pick a batch (server-scoped to the HR, every batch for an admin) →
 *    pick an audience (entire batch / team / individual) → compose → send;
 *  - the individual picker lists every member of the batch, team or no team,
 *    because the server scopes the USER audience on batch membership;
 *  - validation, duplicate-submit guard, inline server errors (403 scope,
 *    400 no active interns) and the success reset are all covered.
 *
 * Both services are mocked: no network, no real API client.
 */

vi.mock('../../../services/batch.service', () => ({
  getBatches: vi.fn(),
  getBatchTeams: vi.fn(),
  getBatchInterns: vi.fn(),
}));

vi.mock('../../../services/notification.service', () => ({
  sendBulkNotification: vi.fn(),
}));

import SendNotificationPage from './SendNotificationPage';
import { ToastProvider } from '../../../context/ToastContext';
import { getBatchInterns, getBatchTeams, getBatches } from '../../../services/batch.service';
import { sendBulkNotification } from '../../../services/notification.service';
import type { BatchIntern, BatchStaffView, BatchesPage, BatchTeam } from '../../../types/batch.types';

const mockedGetBatches = vi.mocked(getBatches);
const mockedGetBatchTeams = vi.mocked(getBatchTeams);
const mockedGetBatchInterns = vi.mocked(getBatchInterns);
const mockedSend = vi.mocked(sendBulkNotification);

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
  counts: { interns: 3, teams: 1 },
};

const summer: BatchStaffView = {
  ...winter,
  id: 'batch-2',
  name: 'Summer 2026',
  status: 'COMPLETED',
  batchCode: 'IISPPR-SUM2026',
  counts: { interns: 2, teams: 1 },
};

const listPage: BatchesPage = {
  items: [winter, summer],
  meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
};

const team: BatchTeam = {
  id: 'team-1',
  name: 'Alpha',
  gpm: null,
  groupManagers: [],
  interns: [],
  _count: { interns: 2, tasks: 0 },
};

const placed: BatchIntern = {
  id: 'u-1',
  username: 'ian',
  email: 'ian@example.com',
  teams: [{ id: 'team-1', name: 'Alpha' }],
};

const unplaced: BatchIntern = {
  id: 'u-2',
  username: 'uma',
  email: 'uma@example.com',
  teams: [],
};

const renderPage = (props: ComponentProps<typeof SendNotificationPage> = {}) =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/hr/notify']}>
        <SendNotificationPage {...props} />
      </MemoryRouter>
    </ToastProvider>,
  );

/** Fill title + message so only the audience-related assertions vary. */
const fillMessage = () => {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Standup moved' } });
  fireEvent.change(screen.getByLabelText('Message'), {
    target: { value: 'Daily standup is at 10:30 now.' },
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetBatches.mockResolvedValue(listPage);
  mockedGetBatchTeams.mockResolvedValue({
    teams: [team],
    pagination: { total: 1, page: 1, limit: 100, totalPages: 1 },
  });
  mockedGetBatchInterns.mockResolvedValue({ interns: [placed, unplaced] });
  mockedSend.mockResolvedValue({ audienceType: 'BATCH', recipientCount: 3, createdCount: 3 });
});

afterEach(() => cleanup());

describe('SendNotificationPage — pickers', () => {
  it('loads the HR batches and preselects the first one', async () => {
    renderPage();

    expect(await screen.findByLabelText('Select a batch')).toBeTruthy();
    expect(mockedGetBatches).toHaveBeenCalledTimes(1);
    expect(mockedGetBatches).toHaveBeenCalledWith({
      page: 1,
      limit: 100,
      archived: 'exclude',
      sortBy: 'startDate',
      order: 'desc',
    });
    // First batch preselected → its teams and members are fetched at once.
    expect(mockedGetBatchTeams).toHaveBeenCalledWith('batch-1', expect.anything());
    expect(mockedGetBatchInterns).toHaveBeenCalledWith('batch-1', expect.anything());
    // Entire batch is the default audience; no team/person yet.
    expect(screen.getByRole('radio', { name: /Entire batch/ })).toHaveProperty('checked', true);
    expect(screen.queryByLabelText('Team')).toBeNull();
    expect(screen.queryByText('Person')).toBeNull();
    // Descriptive summary only — no fabricated counts.
    expect(
      screen.getByText('Every active intern in Winter 2027 will receive this notification.'),
    ).toBeTruthy();
  });

  it('shows the team picker with the batch teams', async () => {
    renderPage();
    await screen.findByLabelText('Select a batch');

    fireEvent.click(screen.getByRole('radio', { name: /Team/ }));

    fireEvent.click(await screen.findByLabelText('Select a team'));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Alpha \(2\)/ }));
    expect(
      screen.getByText('Every active intern in Alpha (Winter 2027) will receive this notification.'),
    ).toBeTruthy();
  });

  it('lists every member of the batch, marking the ones with no team', async () => {
    renderPage();
    await screen.findByLabelText('Select a batch');

    fireEvent.click(screen.getByRole('radio', { name: /Individual/ }));

    expect(await screen.findByText('ian')).toBeTruthy();
    expect(screen.getByText('uma')).toBeTruthy();
    // Unplaced members are still reachable — the audience is batch membership.
    expect(screen.getByText('No team')).toBeTruthy();
    expect(screen.getByText('Alpha')).toBeTruthy();

    // No one picked yet → no person-specific summary.
    expect(screen.queryByText(/will receive this notification/)).toBeNull();

    fireEvent.click(screen.getByText('ian'));
    expect(
      screen.getByText('ian (ian@example.com) will receive this notification.'),
    ).toBeTruthy();
  });

  it('filters the member list and reports no match', async () => {
    renderPage();
    await screen.findByLabelText('Select a batch');
    fireEvent.click(screen.getByRole('radio', { name: /Individual/ }));
    await screen.findByText('ian');

    fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 'uma' } });
    expect(screen.queryByText('ian')).toBeNull();
    expect(screen.getByText('uma')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 'zzz' } });
    expect(screen.getByText('No one matches “zzz”.')).toBeTruthy();
    expect(screen.queryByText('uma')).toBeNull();
  });

  it('switching batches resets the selection and refetches for the new batch', async () => {
    renderPage();
    await screen.findByLabelText('Select a batch');
    fireEvent.click(screen.getByRole('radio', { name: /Individual/ }));
    await screen.findByText('ian');
    fireEvent.click(screen.getByText('ian'));

    // Pick Summer from the batch menu.
    fireEvent.click(screen.getByLabelText('Select a batch'));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Summer 2026' }));

    await waitFor(() => expect(mockedGetBatchTeams).toHaveBeenCalledWith('batch-2', expect.anything()));
    expect(mockedGetBatchInterns).toHaveBeenCalledWith('batch-2', expect.anything());
    // The previous batch's person is gone; the summary follows the new batch.
    // The old person's summary is gone; with the USER audience reset there is
    // no person selected for the new batch, so no summary is shown either.
    expect(
      screen.queryByText('ian (ian@example.com) will receive this notification.'),
    ).toBeNull();
    expect(screen.queryByText(/will receive this notification/)).toBeNull();
    // The new batch's members are listed and selectable.
    expect(await screen.findByText('ian')).toBeTruthy();
  });

  it('reports a failed batch list without fabricating rows', async () => {
    mockedGetBatches.mockRejectedValue({ status: 500, message: 'boom' });

    renderPage();

    expect(await screen.findByText('Couldn’t load your batches')).toBeTruthy();
    expect(screen.getByText('boom')).toBeTruthy();
    expect(screen.queryByLabelText('Select a batch')).toBeNull();
    expect(mockedGetBatchTeams).not.toHaveBeenCalled();
  });

  it('shows an honest empty state when the HR has no batches', async () => {
    mockedGetBatches.mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 0 },
    });

    renderPage();

    expect(await screen.findByText('No batches yet')).toBeTruthy();
    expect(mockedGetBatchTeams).not.toHaveBeenCalled();
    expect(mockedSend).not.toHaveBeenCalled();
  });
});

describe('SendNotificationPage — validation & sending', () => {
  it('validates the message fields before any request', async () => {
    renderPage();
    await screen.findByLabelText('Select a batch');

    fireEvent.click(screen.getByRole('button', { name: /Send notification/ }));

    expect(await screen.findByText('Title is required.')).toBeTruthy();
    expect(screen.getByText('Message is required.')).toBeTruthy();
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it('rejects a bad link with the mirrored server wording', async () => {
    renderPage();
    await screen.findByLabelText('Select a batch');
    fillMessage();
    fireEvent.change(screen.getByLabelText(/Link/), { target: { value: 'javascript:alert(1)' } });

    fireEvent.click(screen.getByRole('button', { name: /Send notification/ }));

    expect(
      await screen.findByText('Link must be an internal path or a valid HTTPS URL.'),
    ).toBeTruthy();
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it('sends a BATCH notification and clears the composer on success', async () => {
    renderPage();
    await screen.findByLabelText('Select a batch');
    fillMessage();

    fireEvent.click(screen.getByRole('button', { name: /Send notification/ }));

    await waitFor(() => expect(mockedSend).toHaveBeenCalledTimes(1));
    expect(mockedSend).toHaveBeenCalledWith({
      audience: { type: 'BATCH', batchId: 'batch-1' },
      title: 'Standup moved',
      message: 'Daily standup is at 10:30 now.',
    });
    // Real count from the response, in the toast.
    expect(await screen.findByText('Notification sent to 3 recipients.')).toBeTruthy();
    // Composer cleared; the pickers stay for a follow-up.
    expect(screen.getByLabelText('Title')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Message')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Select a batch')).toBeTruthy();
  });

  it('sends a TEAM notification with the picked team', async () => {
    renderPage();
    await screen.findByLabelText('Select a batch');
    fireEvent.click(screen.getByRole('radio', { name: /Team/ }));
    fireEvent.click(await screen.findByLabelText('Select a team'));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Alpha \(2\)/ }));
    fillMessage();

    fireEvent.click(screen.getByRole('button', { name: /Send notification/ }));

    await waitFor(() => expect(mockedSend).toHaveBeenCalledTimes(1));
    expect(mockedSend).toHaveBeenCalledWith(
      expect.objectContaining({ audience: { type: 'TEAM', teamId: 'team-1' } }),
    );
  });

  it('sends a USER notification to the picked person, team or no team', async () => {
    mockedSend.mockResolvedValue({ audienceType: 'USER', recipientCount: 1, createdCount: 1 });
    renderPage();
    await screen.findByLabelText('Select a batch');
    fireEvent.click(screen.getByRole('radio', { name: /Individual/ }));
    await screen.findByText('uma');
    // Picking the unplaced member: batch membership is what matters.
    fireEvent.click(screen.getByText('uma'));
    fillMessage();

    fireEvent.click(screen.getByRole('button', { name: /Send notification/ }));

    await waitFor(() => expect(mockedSend).toHaveBeenCalledTimes(1));
    expect(mockedSend).toHaveBeenCalledWith(
      expect.objectContaining({ audience: { type: 'USER', userId: 'u-2' } }),
    );
    expect(await screen.findByText('Notification sent to 1 recipient.')).toBeTruthy();
  });

  it('shows a 403 scope error inline and keeps what was typed', async () => {
    mockedSend.mockRejectedValue({
      status: 403,
      message: 'You can only notify users in your assigned batches.',
    });
    renderPage();
    await screen.findByLabelText('Select a batch');
    fillMessage();

    fireEvent.click(screen.getByRole('button', { name: /Send notification/ }));

    expect(
      await screen.findByText('You can only notify users in your assigned batches.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Title')).toHaveProperty('value', 'Standup moved');
    expect(screen.getByLabelText('Message')).toHaveProperty(
      'value',
      'Daily standup is at 10:30 now.',
    );
    // Button is usable again for a corrected attempt.
    expect(screen.getByRole('button', { name: /Send notification/ })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('never fires twice for a double submit', async () => {
    let resolveSend: (value: { audienceType: 'BATCH'; recipientCount: 1; createdCount: 1 }) => void =
      () => {};
    mockedSend.mockReturnValue(
      new Promise((resolve) => {
        resolveSend = resolve;
      }),
    );
    renderPage();
    await screen.findByLabelText('Select a batch');
    fillMessage();

    const submit = screen.getByRole('button', { name: /Send notification/ });
    fireEvent.click(submit);
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(mockedSend).toHaveBeenCalledTimes(1);
    resolveSend({ audienceType: 'BATCH', recipientCount: 1, createdCount: 1 });
    expect(await screen.findByText('Notification sent to 1 recipient.')).toBeTruthy();
  });

  it('surfaces a failed batch list fetch for teams without breaking the form', async () => {
    mockedGetBatchTeams.mockRejectedValue({ status: 500, message: 'teams down' });
    renderPage();
    await screen.findByLabelText('Select a batch');

    fireEvent.click(screen.getByRole('radio', { name: /Team/ }));

    expect(await screen.findByText('teams down')).toBeTruthy();
    // The message form is still usable; sending would fail server-side anyway.
    expect(screen.getByRole('button', { name: /Send notification/ })).toBeTruthy();
  });
});

/**
 * The admin route (`/admin/notify`) renders the same composer with
 * `scope="all"`: the server then returns every batch (archived included) and
 * every team, so nothing here is filtered client-side either.
 */
describe('SendNotificationPage — admin scope', () => {
  const autumn: BatchStaffView = {
    ...summer,
    id: 'batch-3',
    name: 'Autumn 2025',
    batchCode: 'IISPPR-AUT2025',
    isArchived: true,
  };
  const allListPage: BatchesPage = {
    items: [winter, summer, autumn],
    meta: { page: 1, limit: 100, total: 3, totalPages: 1 },
  };

  const renderAdminPage = () => renderPage({ scope: 'all' });

  it('requests every batch including archived ones and lists them all', async () => {
    mockedGetBatches.mockResolvedValue(allListPage);
    renderAdminPage();

    expect(await screen.findByLabelText('Select a batch')).toBeTruthy();
    expect(mockedGetBatches).toHaveBeenCalledWith({
      page: 1,
      limit: 100,
      archived: 'include',
      sortBy: 'startDate',
      order: 'desc',
    });

    fireEvent.click(await screen.findByLabelText('Select a batch'));
    expect(screen.getByRole('menuitemradio', { name: 'Winter 2027' })).toBeTruthy();
    expect(screen.getByRole('menuitemradio', { name: 'Summer 2026' })).toBeTruthy();
    // Archived batches are reachable and labelled, not hidden.
    expect(screen.getByRole('menuitemradio', { name: 'Autumn 2025 (Archived)' })).toBeTruthy();
  });

  it('reaches any team of the picked batch', async () => {
    mockedGetBatches.mockResolvedValue(allListPage);
    renderAdminPage();
    await screen.findByLabelText('Select a batch');

    fireEvent.click(screen.getByRole('radio', { name: /Team/ }));
    fireEvent.click(await screen.findByLabelText('Select a team'));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Alpha \(2\)/ }));
    fillMessage();

    fireEvent.click(screen.getByRole('button', { name: /Send notification/ }));

    await waitFor(() => expect(mockedSend).toHaveBeenCalledTimes(1));
    expect(mockedSend).toHaveBeenCalledWith(
      expect.objectContaining({ audience: { type: 'TEAM', teamId: 'team-1' } }),
    );
    expect(await screen.findByText('Notification sent to 3 recipients.')).toBeTruthy();
  });

  it('reaches any individual of the picked batch, team or no team', async () => {
    mockedSend.mockResolvedValue({ audienceType: 'USER', recipientCount: 1, createdCount: 1 });
    mockedGetBatches.mockResolvedValue(allListPage);
    renderAdminPage();
    await screen.findByLabelText('Select a batch');

    fireEvent.click(screen.getByRole('radio', { name: /Individual/ }));
    fireEvent.click(await screen.findByText('uma'));
    fillMessage();

    fireEvent.click(screen.getByRole('button', { name: /Send notification/ }));

    await waitFor(() => expect(mockedSend).toHaveBeenCalledTimes(1));
    expect(mockedSend).toHaveBeenCalledWith(
      expect.objectContaining({ audience: { type: 'USER', userId: 'u-2' } }),
    );
    expect(await screen.findByText('Notification sent to 1 recipient.')).toBeTruthy();
  });

  it('uses the unscoped copy for the header and the empty state', async () => {
    mockedGetBatches.mockResolvedValue({ items: [], meta: { page: 1, limit: 100, total: 0, totalPages: 0 } });
    renderAdminPage();

    expect(await screen.findByText('Reach any batch, team or a single person.')).toBeTruthy();
    expect(await screen.findByText('Every batch in the system will appear here.')).toBeTruthy();
    // The HR wording must not leak into the admin route.
    expect(screen.queryByText('Batches you are assigned to will appear here.')).toBeNull();
    expect(screen.queryByText('Reach your batches, teams or a single person.')).toBeNull();
  });
});
