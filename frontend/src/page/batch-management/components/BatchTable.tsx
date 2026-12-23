import type { MouseEvent as ReactMouseEvent } from 'react';

import Badge from '../../../component/ui/Badge';
import Button from '../../../component/Button';
import EmptyState from '../../../component/ui/EmptyState';
import { BATCH_STATUS_LABELS, BATCH_STATUS_TONES, formatBatchDay } from '../../../data/batch.data';
import type { BatchStaffView } from '../../../types/batch.types';

interface BatchTableProps {
  batches: readonly BatchStaffView[];
  /** Id of the row with an in-flight delete / restore mutation. */
  pendingId?: string | null;
  /** Restore is ADMIN-only on the server; archived rows only reach admins. */
  canRestore: boolean;
  /** Copy for the empty state — differs for "no batches yet" vs "no matches". */
  emptyTitle: string;
  emptyDescription: string;
  onOpenBatch: (batch: BatchStaffView) => void;
  onEdit: (batch: BatchStaffView) => void;
  onDelete: (batch: BatchStaffView) => void;
  onRestore: (batch: BatchStaffView) => void;
}

/** Stops the row-level click from also firing (controls inside the row). */
const stopRowClick = (event: ReactMouseEvent) => event.stopPropagation();

function StatusBadges({ batch }: { batch: BatchStaffView }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone={BATCH_STATUS_TONES[batch.status]} dot>
        {BATCH_STATUS_LABELS[batch.status]}
      </Badge>
      {batch.isArchived && (
        <Badge tone="bad" dot>
          Archived
        </Badge>
      )}
    </span>
  );
}

const TH_CLASS = 'px-5 py-3.5 text-sm font-medium leading-5 text-ink-500 first:pl-6 last:pr-6';
const TD_CLASS = 'px-5 py-3.5 align-middle first:pl-6 last:pr-6';

/**
 * Responsive batch list.
 *
 * Desktop (≥ md) renders a real table; below that each batch becomes a card
 * with the same information — both layouts share `StatusBadges` and the
 * action controls, so they can never drift apart. Row clicks open the details
 * page; controls inside the row stop propagation (same contract as
 * `UsersTable`).
 */
export default function BatchTable({
  batches,
  pendingId = null,
  canRestore,
  emptyTitle,
  emptyDescription,
  onOpenBatch,
  onEdit,
  onDelete,
  onRestore,
}: BatchTableProps) {
  if (batches.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  const actions = (batch: BatchStaffView) => {
    const isPending = pendingId === batch.id;

    if (batch.isArchived) {
      return (
        <Button
          size="sm"
          variant="secondary"
          disabled={!canRestore}
          loading={isPending}
          loadingLabel="Restoring…"
          onClick={() => onRestore(batch)}
        >
          Restore
        </Button>
      );
    }

    return (
      <>
        <Button size="sm" variant="outline" onClick={() => onEdit(batch)}>
          Edit
        </Button>
        <Button
          size="sm"
          variant="secondary"
          loading={isPending}
          loadingLabel="Deleting…"
          onClick={() => onDelete(batch)}
        >
          Delete
        </Button>
      </>
    );
  };

  return (
    <>
      {/* ---------------------------------------------------------------- */}
      {/* Desktop: table (≥ md)                                            */}
      {/* ---------------------------------------------------------------- */}
      <div className="hidden md:block">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-grey-50">
              <th scope="col" className={TH_CLASS}>
                Batch
              </th>
              <th scope="col" className={TH_CLASS}>
                Status
              </th>
              <th scope="col" className={`${TH_CLASS} hidden lg:table-cell`}>
                Start
              </th>
              <th scope="col" className={`${TH_CLASS} hidden xl:table-cell`}>
                End
              </th>
              <th scope="col" className={TH_CLASS}>
                Interns
              </th>
              <th scope="col" className={`${TH_CLASS} hidden lg:table-cell`}>
                Teams
              </th>
              <th scope="col" className={`${TH_CLASS} text-right`}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {batches.map((batch) => (
              <tr
                key={batch.id}
                onClick={() => onOpenBatch(batch)}
                className="cursor-pointer border-b border-grey-50 transition-colors last:border-0 hover:bg-grey-25"
              >
                <td className={TD_CLASS}>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenBatch(batch);
                    }}
                    className="flex min-w-0 flex-col rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
                  >
                    <span className="truncate text-sm font-semibold leading-5 text-ink">{batch.name}</span>
                    <span className="truncate font-mono text-xs leading-4 text-ink-500">{batch.batchCode}</span>
                  </button>
                </td>
                <td className={TD_CLASS}>
                  <StatusBadges batch={batch} />
                </td>
                <td className={`${TD_CLASS} hidden lg:table-cell`}>
                  <span className="text-sm leading-5 text-ink-600">{formatBatchDay(batch.startDay)}</span>
                </td>
                <td className={`${TD_CLASS} hidden xl:table-cell`}>
                  <span className="text-sm leading-5 text-ink-600">{formatBatchDay(batch.endDay)}</span>
                </td>
                <td className={TD_CLASS}>
                  <span className="text-sm leading-5 text-ink-600">{batch.counts.interns}</span>
                </td>
                <td className={`${TD_CLASS} hidden lg:table-cell`}>
                  <span className="text-sm leading-5 text-ink-600">{batch.counts.teams}</span>
                </td>
                <td className={`${TD_CLASS} text-right`} onClick={stopRowClick}>
                  <div className="flex flex-wrap items-center justify-end gap-2">{actions(batch)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* Mobile / tablet: cards (< md)                                     */}
      {/* ---------------------------------------------------------------- */}
      <ul className="flex flex-col gap-3 p-4 md:hidden">
        {batches.map((batch) => (
          <li
            key={batch.id}
            className="flex flex-col gap-3 rounded-2xl border border-grey-50 bg-surface p-4 shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)]"
          >
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => onOpenBatch(batch)}
                className="flex min-w-0 flex-col rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
              >
                <span className="truncate text-sm font-semibold leading-5 text-ink">{batch.name}</span>
                <span className="truncate font-mono text-xs leading-4 text-ink-500">{batch.batchCode}</span>
              </button>
              <StatusBadges batch={batch} />
            </div>

            <p className="text-xs leading-4 text-ink-500">
              {formatBatchDay(batch.startDay)} – {formatBatchDay(batch.endDay)} · {batch.counts.interns} intern
              {batch.counts.interns === 1 ? '' : 's'} · {batch.counts.teams} team{batch.counts.teams === 1 ? '' : 's'}
            </p>

            <div className="flex flex-wrap gap-2 border-t border-grey-50 pt-3">{actions(batch)}</div>
          </li>
        ))}
      </ul>
    </>
  );
}
