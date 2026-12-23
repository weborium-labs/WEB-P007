import SearchInput from '../../../component/ui/SearchInput';
import Dropdown from '../../../component/ui/Dropdown';
import {
  ARCHIVE_FILTER_OPTIONS,
  BATCH_SORT_OPTIONS,
  BATCH_STATUS_FILTER_OPTIONS,
} from '../../../data/batch.data';
import type { ArchiveFilter, BatchSortKey, BatchStatusUiFilter } from '../../../types/batch.types';

interface BatchToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  status: BatchStatusUiFilter;
  onStatusChange: (value: BatchStatusUiFilter) => void;
  sort: BatchSortKey;
  onSortChange: (value: BatchSortKey) => void;
  /** Admin only — the server ignores `archived` for every other role. */
  archived: ArchiveFilter;
  showArchivedFilter: boolean;
  onArchivedChange: (value: ArchiveFilter) => void;
  /** Result summary shown right of the controls (e.g. "24 batches"). */
  resultLabel?: string;
  isSearching?: boolean;
}

/**
 * Search + filters strip above the batches table.
 *
 * All controls are controlled by the page (which keeps them in the URL), so a
 * refresh or a back-navigation restores the exact view — same contract as
 * `UsersToolbar`.
 */
export default function BatchToolbar({
  search,
  onSearchChange,
  status,
  onStatusChange,
  sort,
  onSortChange,
  archived,
  showArchivedFilter,
  onArchivedChange,
  resultLabel,
  isSearching = false,
}: BatchToolbarProps) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-1">
        <SearchInput
          value={search}
          onChange={onSearchChange}
          label="Search batches by name"
          placeholder="Search batch name…"
          className="w-full sm:max-w-[360px] lg:flex-1"
        />

        <Dropdown
          value={status}
          options={BATCH_STATUS_FILTER_OPTIONS}
          onChange={onStatusChange}
          label="Filter by batch status"
          size="md"
          triggerClassName="w-full sm:w-auto lg:min-w-[168px]"
        />

        {showArchivedFilter && (
          <Dropdown
            value={archived}
            options={ARCHIVE_FILTER_OPTIONS}
            onChange={onArchivedChange}
            label="Filter archived batches"
            size="md"
            triggerClassName="w-full sm:w-auto lg:min-w-[168px]"
          />
        )}

        <Dropdown
          value={sort}
          options={[...BATCH_SORT_OPTIONS]}
          onChange={onSortChange}
          label="Sort batches"
          size="md"
          triggerClassName="w-full sm:w-auto lg:min-w-[168px]"
        />
      </div>

      {resultLabel && (
        <p
          aria-live="polite"
          className={`shrink-0 text-sm leading-5 text-ink-500 transition-opacity ${
            isSearching ? 'opacity-60' : 'opacity-100'
          }`}
        >
          {resultLabel}
        </p>
      )}
    </div>
  );
}
