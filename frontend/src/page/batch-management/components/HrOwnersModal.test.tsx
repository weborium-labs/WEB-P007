import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import HrOwnersModal from './HrOwnersModal';
import type { AssignHrPayload, BatchHrUser, BatchStaffView } from '../../../types/batch.types';

/**
 * Interaction tests for the HR-owner dialog: type-ahead search (debounced,
 * one in-flight request), selection add/remove, the pristine and 20-owner
 * guards, duplicate-submit protection, the full-replace save payload and
 * inline server-error handling.
 */

vi.mock('../../../services/batch.service', () => ({
  searchHrCandidates: vi.fn(),
}));

import { searchHrCandidates } from '../../../services/batch.service';

const mockedSearch = vi.mocked(searchHrCandidates);

const HR_RITA = '11111111-1111-4111-8111-111111111111';
const HR_RAVI = '22222222-2222-4222-8222-222222222222';
const HR_MEERA = '33333333-3333-4333-8333-333333333333';

const rita: BatchHrUser = { id: HR_RITA, username: 'rita', email: 'rita@example.com' };
const ravi = { id: HR_RAVI, username: 'ravi', email: 'ravi@example.com' };
const meera = { id: HR_MEERA, username: 'meera', email: 'meera@example.com' };

const makeBatch = (hr: BatchHrUser[]): BatchStaffView => ({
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
  hr,
  counts: { interns: 12, teams: 2 },
});

const batch = makeBatch([rita]);

/** Resolves the initial candidate fetch with the two selectable users. */
const resolveInitialSearch = () =>
  mockedSearch.mockResolvedValue({ users: [ravi, meera] });

const renderModal = (onAssign = vi.fn(() => Promise.resolve()), onClose = vi.fn()) => {
  render(<HrOwnersModal batch={batch} onAssign={onAssign} onClose={onClose} />);
  return { onAssign, onClose };
};

/** Waits out the 400 ms debounce so the settled query hits the service. */
const settleDebounce = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 450)));

beforeEach(() => {
  vi.clearAllMocks();
  resolveInitialSearch();
});

afterEach(() => cleanup());

describe('HrOwnersModal — search', () => {
  it('loads candidates on open and never offers an already-selected owner', async () => {
    renderModal();

    expect(screen.getByText('rita')).toBeTruthy();
    // Blank query on open — the service omits the `search` param for it.
    expect(mockedSearch).toHaveBeenCalledWith('', expect.anything());

    expect(await screen.findByRole('button', { name: /ravi/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /meera/ })).toBeTruthy();
    // The current owner is filtered out of the results — no duplicate entry.
    expect(screen.queryByRole('button', { name: /rita@example/ })).toBeNull();
  });

  it('debounces typing and sends the settled query to the API', async () => {
    renderModal();
    await screen.findByRole('button', { name: /ravi/ });

    fireEvent.change(screen.getByLabelText('Search HR users'), { target: { value: 'rav' } });

    // Still the initial request only — the keystroke has not fired yet.
    expect(mockedSearch).toHaveBeenCalledTimes(1);

    await settleDebounce();
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledTimes(2));
    expect(mockedSearch).toHaveBeenLastCalledWith('rav', expect.anything());
  });

  it('shows the server message inline when the search fails', async () => {
    mockedSearch
      .mockResolvedValueOnce({ users: [ravi, meera] })
      .mockRejectedValueOnce({ status: 500, message: 'Boom.' });
    renderModal();
    await screen.findByRole('button', { name: /ravi/ });

    fireEvent.change(screen.getByLabelText('Search HR users'), { target: { value: 'x' } });
    await settleDebounce();

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Boom.');
  });

  it('reports an empty result set instead of a blank panel', async () => {
    mockedSearch.mockResolvedValue({ users: [] });
    renderModal();

    expect(await screen.findByText('No active HR users found.')).toBeTruthy();
  });
});

describe('HrOwnersModal — selection', () => {
  it('adds and removes owners, disabling save again once nothing changed', async () => {
    const { onAssign, onClose } = renderModal();
    await screen.findByRole('button', { name: /ravi/ });

    // Pristine: nothing changed yet.
    const save = screen.getByRole('button', { name: 'Save owners' });
    expect(save).toHaveProperty('disabled', true);
    expect(screen.getByText('No changes to save yet.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /ravi/ }));
    expect(screen.getByLabelText('Remove ravi')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save owners' })).toHaveProperty('disabled', false);
    // The result row disappears once selected.
    expect(screen.queryByRole('button', { name: /ravi@example/ })).toBeNull();

    fireEvent.click(screen.getByLabelText('Remove ravi'));
    expect(screen.queryByLabelText('Remove ravi')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save owners' })).toHaveProperty('disabled', true);

    // No save happened at any point.
    fireEvent.click(screen.getByRole('button', { name: 'Save owners' }));
    expect(onAssign).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('saves the complete owner set and closes on success', async () => {
    const { onAssign, onClose } = renderModal();
    await screen.findByRole('button', { name: /ravi/ });

    fireEvent.click(screen.getByRole('button', { name: /ravi/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save owners' }));

    await waitFor(() =>
      expect(onAssign).toHaveBeenCalledWith('batch-1', {
        hrIds: [HR_RITA, HR_RAVI],
      } satisfies AssignHrPayload),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('cannot issue a second save while one is in flight', async () => {
    let finish: (() => void) | undefined;
    const onAssign = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    renderModal(onAssign);
    await screen.findByRole('button', { name: /ravi/ });

    fireEvent.click(screen.getByRole('button', { name: /ravi/ }));
    const save = screen.getByRole('button', { name: 'Save owners' });
    fireEvent.click(save);
    fireEvent.click(save);
    fireEvent.click(save);

    expect(onAssign).toHaveBeenCalledTimes(1);
    expect(save).toHaveProperty('disabled', true);

    await act(async () => finish?.());
  });

  it('keeps the selection and shows the server message when the save fails', async () => {
    const onAssign = vi.fn(() =>
      Promise.reject({ status: 409, message: 'Archived batches cannot be edited. Restore the batch first.' }),
    );
    const onClose = vi.fn();
    renderModal(onAssign, onClose);
    await screen.findByRole('button', { name: /ravi/ });

    fireEvent.click(screen.getByRole('button', { name: /ravi/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save owners' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Archived batches cannot be edited. Restore the batch first.',
    );
    expect(onClose).not.toHaveBeenCalled();
    // Nothing the user picked is lost.
    expect(screen.getByLabelText('Remove ravi')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save owners' })).toHaveProperty('disabled', false);
  });

  it('refuses to add a 21st owner', async () => {
    const owners: BatchHrUser[] = Array.from({ length: 20 }, (_, i) => ({
      id: `00000000-0000-4000-8000-00000000${String(i).padStart(4, '0')}`,
      username: `owner${i}`,
      email: `owner${i}@example.com`,
    }));
    const onAssign = vi.fn(() => Promise.resolve());
    render(
      <HrOwnersModal batch={makeBatch(owners)} onAssign={onAssign} onClose={vi.fn()} />,
    );

    expect(await screen.findByText('A batch can have at most 20 HR owners.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /ravi/ })).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: /ravi/ }));
    expect(screen.queryByLabelText('Remove ravi')).toBeNull();
  });
});

describe('HrOwnersModal — dismissal', () => {
  it('closes on Escape while idle', async () => {
    const { onClose } = renderModal();
    await screen.findByRole('button', { name: /ravi/ });

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on Escape while a save is in flight', async () => {
    const onAssign = vi.fn(() => new Promise<void>(() => {}));
    const onClose = vi.fn();
    renderModal(onAssign, onClose);
    await screen.findByRole('button', { name: /ravi/ });

    fireEvent.click(screen.getByRole('button', { name: /ravi/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save owners' }));
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
    expect(onAssign).toHaveBeenCalledTimes(1);
  });
});
