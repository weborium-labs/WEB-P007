import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import Button from '../../component/Button';
import UsersTable from '../../component/admin-dashboard/UsersTable';
import UsersToolbar from '../../component/admin-dashboard/UsersToolbar';
import PageHeader from '../../component/ui/PageHeader';
import Pagination from '../../component/ui/Pagination';
import { SORT_QUERY } from '../../data/admin.data';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import {
  usersSearchStateSchema,
  type ListUsersParams,
  type ListUsersResponse,
  type SortKey,
  type UpdateUserPayload,
  type UserStatusFilter,
  type UserRole,
} from '../../lib/admin.schemas';
import { listUsers, updateUser } from '../../services/admin.service';
import { useAuthStore } from '../../store/auth.store';
import { useToast } from '../../context/ToastContext';
import type { ApiClientError } from '../../api/apiClient';
import type { AdminUserListItem } from '../../lib/admin.schemas';


const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 400;

interface SearchState {
  page: number;
  q: string;
  role?: UserRole;
  status: UserStatusFilter;
  sort: SortKey;
}

const toSearchState = (params: URLSearchParams): SearchState => {
  const parsed = usersSearchStateSchema.safeParse({
    page: Number(params.get('page') ?? 1),
    q: params.get('q') ?? '',
    role: params.get('role') ?? undefined,
    status: params.get('status') ?? 'all',
    sort: params.get('sort') ?? 'newest',
  });

  return parsed.success ? parsed.data : { page: 1, q: '', status: 'all', sort: 'newest' };
};


export default function UsersPage() {
  useDocumentTitle('Users');
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const state = useMemo(() => toSearchState(searchParams), [searchParams]);
  const [searchInput, setSearchInput] = useState(state.q);
  const debouncedSearch = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS);

  const updateParams = useCallback(
    (patch: Partial<SearchState>, options: { replace?: boolean } = {}) => {
      const next = new URLSearchParams(searchParams);

      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === '') {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }
      }

      if (!('page' in patch)) next.delete('page');

      setSearchParams(next, { replace: options.replace ?? true });
    },
    [searchParams, setSearchParams],
  );

  // Adopt an external change of `q` (back/forward, deep link) into the box.
  //
  // This must run on *every* `q` change. The previous guard also required `q`
  // to differ from the debounced input, so `lastSyncedQ` stayed stale forever
  // after the first search — the block and the effect below then "corrected"
  // each other alternately: box cleared → URL cleared → box refilled with the
  // stale query → URL refilled → box cleared … looping the query and a
  // `GET /admin/users` on every debounce tick.
  const [lastSyncedQ, setLastSyncedQ] = useState(state.q);
  if (state.q !== lastSyncedQ) {
    setLastSyncedQ(state.q);
    // Follow the URL only when the box does not already hold that query, so
    // an in-flight keystroke is never clobbered by our own write coming back.
    if (state.q !== searchInput.trim()) setSearchInput(state.q);
  }

  // Push the box to the URL only once the debounce has caught up with it.
  // Right after an adoption `searchInput` leads `debouncedSearch`, and
  // writing that lagging value would delete the query just restored.
  const isDebounceSettled = debouncedSearch === searchInput;
  useEffect(() => {
    if (!isDebounceSettled) return;
    const trimmed = debouncedSearch.trim();
    if (trimmed === state.q) return;
    updateParams({ q: trimmed || undefined });
  }, [isDebounceSettled, debouncedSearch, state.q, updateParams]);

  const params = useMemo<ListUsersParams>(
    () => ({
      page: state.page,
      limit: PAGE_SIZE,
      search: state.q || undefined,
      role: state.role,
      status: state.status,
      ...SORT_QUERY[state.sort],
    }),
    [state],
  );

  // The previous page stays on screen while the next one loads; the skeleton
  // only shows when there is nothing to show yet. `reloadKey` lets handlers
  // force a refetch (e.g. after a successful update).
  const [data, setData] = useState<ListUsersResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [loadError, setLoadError] = useState<ApiClientError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      setIsFetching(true);
      setLoadError(null);

      try {
        const result = await listUsers(params, controller.signal);
        setData(result);
      } catch (err) {
        if (controller.signal.aborted) return;
        setLoadError(err as ApiClientError);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsFetching(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [params, reloadKey]);

  // Row-level loading state for the single in-flight update.
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);

  const handleUpdate = async (userId: string, payload: UpdateUserPayload) => {
    if (pendingUserId) return;
    setPendingUserId(userId);

    try {
      await updateUser(userId, payload);
      // Rows, counts and sorting all depend on the write — reload the list.
      setReloadKey((key) => key + 1);
    } catch (err) {
      addToast((err as ApiClientError).message || 'Something went wrong.', 'error', 5000, 'Update failed');
    } finally {
      setPendingUserId(null);
    }
  };

  const handleRoleChange = (user: AdminUserListItem, role: UserRole) => {
    if (role === user.role) return;
    void handleUpdate(user.id, { role });
  };

  const handleToggleActive = (user: AdminUserListItem) => {
    void handleUpdate(user.id, { activeStatus: !user.activeStatus });
  };

  const resultLabel = data
    ? data.meta.total === 0
      ? 'No results'
      : `${data.meta.total} ${data.meta.total === 1 ? 'user' : 'users'}`
    : undefined;

  return (
    <main className="@container flex min-h-screen flex-col gap-6 bg-grey-25 pb-8 pl-4 pr-4 pt-6 font-inter sm:pl-10 sm:pr-[34px] sm:pt-8">
      <PageHeader
        title="Users"
        subtitle="Manage roles and access for every account."
        actions={
          <Button variant="outline" size="md" onClick={() => navigate('/admin/dashboard')}>
            Dashboard
          </Button>
        }
      />

      <UsersToolbar
        search={searchInput}
        onSearchChange={setSearchInput}
        role={state.role ?? 'all'}
        onRoleChange={(role) => updateParams({ role: role === 'all' ? undefined : role })}
        status={state.status}
        onStatusChange={(status) =>
          updateParams({
            status: status === 'all' ? undefined : status,
          })
        }
        sort={state.sort}
        onSortChange={(sort) => updateParams({ sort: sort === 'newest' ? undefined : sort })}
        resultLabel={resultLabel}
        isSearching={isFetching}
      />

      <section className="overflow-hidden rounded-2xl border border-grey-50 bg-surface shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)]">
        {isLoading && !data ? (
          <div aria-hidden="true" className="flex flex-col gap-3 p-5">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-12 animate-pulse rounded-lg bg-grey-50" />
            ))}
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <p className="text-base font-semibold leading-6 text-ink">Couldn&rsquo;t load users</p>
            <p className="max-w-sm text-sm leading-5 text-ink-500">
              {loadError.message ?? 'Something went wrong while loading the directory.'}
            </p>
            <Button variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
              Try again
            </Button>
          </div>
        ) : (
          <UsersTable
            users={data?.items ?? []}
            currentUserId={currentUserId ?? ''}
            pendingUserId={pendingUserId}
            onRoleChange={handleRoleChange}
            onToggleActive={handleToggleActive}
            onOpenUser={(user) => navigate(`/admin/users/${user.id}`)}
          />
        )}
      </section>

      {data && (
        <Pagination
          page={data.meta.page}
          totalPages={data.meta.totalPages}
          total={data.meta.total}
          limit={data.meta.limit}
          itemLabel="users"
          onPageChange={(page) => updateParams({ page }, { replace: false })}
        />
      )}
    </main>
  );
}
