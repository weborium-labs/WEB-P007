import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';

import Button from '../../component/Button';
import PageHeader from '../../component/ui/PageHeader';
import Pagination from '../../component/ui/Pagination';
import BatchFormModal from './components/BatchFormModal';
import BatchTable from './components/BatchTable';
import BatchToolbar from './components/BatchToolbar';
import DeleteBatchDialog from './components/DeleteBatchDialog';
import { BATCH_SORT_QUERY } from '../../data/batch.data';
import { useBatchManagement } from './hooks/useBatchManagement';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import {
  batchSearchStateSchema,
  type ArchiveFilter,
  type BatchSortKey,
  type BatchStaffView,
  type BatchStatusUiFilter,
  type CreateBatchPayload,
  type ListBatchesParams,
  type UpdateBatchPayload,
} from '../../types/batch.types';
import { createBatch, deleteBatch, restoreBatch, updateBatch } from '../../services/batch.service';
import { getApiErrorMessage, getApiErrorStatus } from '../../services/onboarding.service';
import { useAuthStore } from '../../store/auth.store';
import { useToast } from '../../context/ToastContext';

const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 400;

interface SearchState {
  page: number;
  q: string;
  status: BatchStatusUiFilter;
  sort: BatchSortKey;
  archived: ArchiveFilter;
}

const DEFAULT_SEARCH_STATE: SearchState = {
  page: 1,
  q: '',
  status: 'all',
  sort: 'start-desc',
  archived: 'exclude',
};

/** URL params → page state; invalid values fall back per-field (`.catch`). */
const toSearchState = (params: URLSearchParams): SearchState => {
  const parsed = batchSearchStateSchema.safeParse({
    page: Number(params.get('page') ?? 1),
    q: params.get('q') ?? '',
    status: params.get('status') ?? 'all',
    sort: params.get('sort') ?? 'start-desc',
    archived: params.get('archived') ?? 'exclude',
  });

  return parsed.success ? parsed.data : DEFAULT_SEARCH_STATE;
};

/**
 * Batch management (ADMIN / HR — the roles the server's `authorize()` rules
 * allow on every batch mutation).
 *
 * List state lives in the URL (search, status, sort, archived, page) so a
 * refresh or back-navigation restores the exact view; fetching is debounced,
 * aborted per parameter set, and refreshed after every successful mutation —
 * the same lifecycle as `UsersPage`.
 */
export default function BatchManagementPage() {
  useDocumentTitle('Batches');
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.user?.role);
  const isAdmin = role === 'ADMIN';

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
  // each other alternately, looping the query and a `GET /batch` on every
  // debounce tick (the same defect as the `/admin/users` search box).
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

  const params = useMemo<ListBatchesParams>(
    () => ({
      page: state.page,
      limit: PAGE_SIZE,
      search: state.q.trim() || undefined,
      status: state.status === 'all' ? undefined : state.status,
      archived: state.archived,
      ...BATCH_SORT_QUERY[state.sort],
    }),
    [state],
  );

  const { data, isLoading, isFetching, loadError, reload } = useBatchManagement(params);

  /* ------------------------------ Mutations ----------------------------- */

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<BatchStaffView | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BatchStaffView | null>(null);
  /** Row with an in-flight delete / restore — blocks repeat submissions. */
  const [pendingId, setPendingId] = useState<string | null>(null);

  /** Refetch, stepping back a page when the mutation emptied the last one. */
  const handleListChanged = useCallback(() => {
    if (data && data.items.length === 1 && state.page > 1) {
      updateParams({ page: state.page - 1 });
    } else {
      reload();
    }
  }, [data, state.page, updateParams, reload]);

  const handleCreate = async (payload: CreateBatchPayload) => {
    // Thrown errors reach the modal and show inline; success closes it.
    const created = await createBatch(payload);
    addToast(`“${created.name}” is ready to use.`, 'success', undefined, 'Batch created');
    // Fresh page 1 so the new batch is in view regardless of sorting.
    updateParams({ page: 1 });
    reload();
  };

  const handleUpdate = async (batchId: string, payload: UpdateBatchPayload) => {
    const updated = await updateBatch(batchId, payload);
    addToast(`“${updated.name}” was updated.`, 'success', undefined, 'Batch updated');
    reload();
  };

  const handleDelete = async () => {
    if (!deleteTarget || pendingId) return;
    const target = deleteTarget;
    setPendingId(target.id);

    try {
      await deleteBatch(target.id);
      addToast(
        `“${target.name}” was archived and removed from active lists.`,
        'success',
        undefined,
        'Batch deleted',
      );
      setDeleteTarget(null);
      handleListChanged();
    } catch (error) {
      addToast(
        getApiErrorMessage(error, 'Could not delete this batch. Please try again.'),
        'error',
        5000,
        'Delete failed',
      );
      // Gone already (deleted from another session) — drop it from the view.
      if (getApiErrorStatus(error) === 404) {
        setDeleteTarget(null);
        handleListChanged();
      }
    } finally {
      setPendingId(null);
    }
  };

  const handleRestore = async (batch: BatchStaffView) => {
    if (pendingId) return;
    setPendingId(batch.id);

    try {
      await restoreBatch(batch.id);
      addToast(`“${batch.name}” was restored.`, 'success', undefined, 'Batch restored');
      handleListChanged();
    } catch (error) {
      addToast(
        getApiErrorMessage(error, 'Could not restore this batch. Please try again.'),
        'error',
        5000,
        'Restore failed',
      );
      if (getApiErrorStatus(error) === 404) handleListChanged();
    } finally {
      setPendingId(null);
    }
  };

  const openCreate = () => {
    setEditingBatch(null);
    setIsFormOpen(true);
  };

  const openEdit = (batch: BatchStaffView) => {
    setEditingBatch(batch);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingBatch(null);
  };

  /* ------------------------------- Render ------------------------------- */

  const resultLabel = data
    ? data.meta.total === 0
      ? 'No results'
      : `${data.meta.total} ${data.meta.total === 1 ? 'batch' : 'batches'}`
    : undefined;

  const hasFilters =
    state.q.trim() !== '' || state.status !== 'all' || (isAdmin && state.archived !== 'exclude');

  return (
    <main className="@container flex min-h-screen flex-col gap-6 bg-grey-25 pb-8 pl-4 pr-4 pt-6 font-inter sm:pl-10 sm:pr-[34px] sm:pt-8">
      <PageHeader
        title="Batches"
        subtitle="Create and manage internship batches — schedules, owners and membership."
        actions={
          <Button size="md" startIcon={<Plus className="size-5" />} onClick={openCreate}>
            Create batch
          </Button>
        }
      />

      <BatchToolbar
        search={searchInput}
        onSearchChange={setSearchInput}
        status={state.status}
        onStatusChange={(status) => updateParams({ status: status === 'all' ? undefined : status })}
        sort={state.sort}
        onSortChange={(sort) => updateParams({ sort: sort === 'start-desc' ? undefined : sort })}
        archived={state.archived}
        showArchivedFilter={isAdmin}
        onArchivedChange={(archived) => updateParams({ archived: archived === 'exclude' ? undefined : archived })}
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
            <p className="text-base font-semibold leading-6 text-ink">Couldn&rsquo;t load batches</p>
            <p className="max-w-sm text-sm leading-5 text-ink-500">
              {loadError.message ?? 'Something went wrong while loading the batches.'}
            </p>
            <Button variant="outline" size="sm" onClick={reload}>
              Try again
            </Button>
          </div>
        ) : (
          <BatchTable
            batches={data?.items ?? []}
            pendingId={pendingId}
            canRestore={isAdmin}
            emptyTitle={hasFilters ? 'No batches found' : 'No batches yet'}
            emptyDescription={
              hasFilters
                ? 'Try a different search term or clear the active filters.'
                : 'Create your first batch to get started.'
            }
            onOpenBatch={(batch) => navigate(`/batches/${batch.id}`)}
            onEdit={openEdit}
            onDelete={(batch) => setDeleteTarget(batch)}
            onRestore={(batch) => void handleRestore(batch)}
          />
        )}
      </section>

      {data && (
        <Pagination
          page={data.meta.page}
          totalPages={data.meta.totalPages}
          total={data.meta.total}
          limit={data.meta.limit}
          itemLabel="batches"
          onPageChange={(page) => updateParams({ page }, { replace: false })}
        />
      )}

      {isFormOpen && (
        <BatchFormModal
          key={editingBatch?.id ?? 'create'}
          batch={editingBatch}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
          onClose={closeForm}
        />
      )}

      <DeleteBatchDialog
        batch={deleteTarget}
        isDeleting={pendingId !== null && pendingId === deleteTarget?.id}
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </main>
  );
}
