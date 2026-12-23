import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

/**
 * Regression tests for the search-box ↔ URL sync on `/admin/users`.
 *
 * The reported bug: pressing the clear (cross) button put the page into a
 * loop — `?q=v` and `/admin/users` alternating, the box filling with `v`
 * then blanking, and `GET /admin/users` hitting the database on every cycle.
 *
 * Cause: the render-time sync block only updated `lastSyncedQ` when `q`
 * *also* differed from the debounced input, so after the first search
 * `lastSyncedQ` was stale forever. That let the block and the debounce
 * effect "correct" each other alternately:
 *
 *   box cleared → debounce pushes q='' → block refills box with stale 'v'
 *   → debounce pushes q='v' → block clears box → … (every 400 ms)
 *
 * Each URL change rebuilds `params`, so every cycle was a real DB request.
 */

vi.mock('../../services/admin.service', () => ({
  listUsers: vi.fn(),
  updateUser: vi.fn(),
}));

import UsersPage from './UsersPage';
import { listUsers } from '../../services/admin.service';
import { ToastProvider } from '../../context/ToastContext';
import type { ListUsersResponse } from '../../lib/admin.schemas';

const mockedListUsers = vi.mocked(listUsers);

const emptyPage: ListUsersResponse = {
  items: [],
  meta: { page: 1, limit: 10, total: 0, totalPages: 0 },
};

const DEBOUNCE_MS = 400;
const SEARCH_LABEL = 'Search users by username or email';

let currentSearch = '';
let navigateTo: ((to: string) => void) | undefined;

/** Records the live URL and router handle for the test to read and drive. */
const recordLocation = (search: string, navigate: (to: string) => void) => {
  currentSearch = search;
  navigateTo = navigate;
};

/** Mirrors the router so the test can assert on the actual URL. */
function LocationProbe() {
  const location = useLocation();
  const navigate = useNavigate();

  // Written from an effect (never during render) so the assignment happens
  // after the commit the test's `act` calls already flush.
  useEffect(() => {
    recordLocation(location.search, navigate);
  }, [location.search, navigate]);

  return null;
}

const renderAt = (url: string) =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/admin/users"
            element={
              <>
                <UsersPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );

/** Runs `steps` debounce windows and flushes the fetch each one triggers. */
const tick = async (steps = 1) => {
  for (let i = 0; i < steps; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    });
    await act(async () => {});
  }
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mockedListUsers.mockResolvedValue(emptyPage);
  currentSearch = '';
  navigateTo = undefined;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('UsersPage — search box ↔ URL sync', () => {
  it('settles after the cross button is pressed instead of looping', async () => {
    renderAt('/admin/users');
    await act(async () => {});
    expect(mockedListUsers).toHaveBeenCalledTimes(1);

    const box = screen.getByLabelText(SEARCH_LABEL) as HTMLInputElement;

    // Type a query and let the debounce push it into the URL.
    fireEvent.change(box, { target: { value: 'v' } });
    await tick(2);
    expect(currentSearch).toBe('?q=v');
    expect(mockedListUsers).toHaveBeenCalledTimes(2);

    // Press the cross — the reported trigger.
    fireEvent.click(screen.getByLabelText('Clear search'));
    await tick(2);

    const settledCalls = mockedListUsers.mock.calls.length;
    expect(box).toHaveProperty('value', '');
    expect(currentSearch).toBe('');

    // Six more debounce windows. A loop keeps refiring — and keeps querying
    // the database — long after the user has let go.
    await tick(6);

    expect(mockedListUsers).toHaveBeenCalledTimes(settledCalls);
    expect(box).toHaveProperty('value', '');
    expect(currentSearch).toBe('');
  });

  it('keeps the box empty after repeated clear presses', async () => {
    renderAt('/admin/users');
    await act(async () => {});

    const box = screen.getByLabelText(SEARCH_LABEL) as HTMLInputElement;

    for (let round = 0; round < 3; round += 1) {
      fireEvent.change(box, { target: { value: `q${round}` } });
      await tick(2);
      expect(currentSearch).toBe(`?q=q${round}`);

      fireEvent.click(screen.getByLabelText('Clear search'));
      await tick(2);
      expect(box).toHaveProperty('value', '');
      expect(currentSearch).toBe('');
    }

    const settledCalls = mockedListUsers.mock.calls.length;
    await tick(4);
    expect(mockedListUsers).toHaveBeenCalledTimes(settledCalls);
  });

  it('adopts an externally changed q (back/forward navigation) into the box', async () => {
    renderAt('/admin/users');
    await act(async () => {});

    const box = screen.getByLabelText(SEARCH_LABEL) as HTMLInputElement;
    expect(box).toHaveProperty('value', '');

    // What the browser back/forward buttons do: the URL changes without the
    // box being touched. The box must follow, or the view lies about itself.
    await act(async () => {
      navigateTo?.('/admin/users?q=restored');
    });
    await tick(2);

    expect(currentSearch).toBe('?q=restored');
    expect(box).toHaveProperty('value', 'restored');
    expect(mockedListUsers).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'restored' }),
      expect.anything(),
    );
  });
});
