import ConfirmDialog from '../../../component/ui/ConfirmDialog';
import { formatBatchDay } from '../../../data/batch.data';
import type { BatchStaffView } from '../../../types/batch.types';

interface DeleteBatchDialogProps {
  /** `null` = closed. */
  batch: BatchStaffView | null;
  /** Drives the confirm button's busy state and blocks repeat deletes. */
  isDeleting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Delete confirmation.
 *
 * The server archives rather than erases (BAT-04), so the copy states the
 * real consequences: the batch leaves every active list, members keep their
 * data, and — because archived batches block the intern dashboard — interns
 * lose access until an admin restores it.
 */
export default function DeleteBatchDialog({ batch, isDeleting, onConfirm, onClose }: DeleteBatchDialogProps) {
  if (!batch) return null;

  const interns = batch.counts.interns;
  const teams = batch.counts.teams;

  return (
    <ConfirmDialog
      open
      title={`Delete “${batch.name}”?`}
      description="The batch is archived and removed from active lists — not erased. Its data is kept, and an admin can restore it later."
      confirmLabel="Delete batch"
      cancelLabel="Cancel"
      loading={isDeleting}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <div className="flex flex-col gap-2">
        {(interns > 0 || teams > 0) && (
          <p className="rounded-lg bg-warn-soft px-3.5 py-2.5 text-left text-[13px] leading-5 text-warn-strong">
            {interns > 0 && (
              <>
                Its {interns} intern{interns === 1 ? '' : 's'} will lose dashboard access until the batch is restored.{' '}
              </>
            )}
            {teams > 0 && (
              <>
                Its {teams} team{teams === 1 ? '' : 's'} {teams === 1 ? 'stays' : 'stay'} attached and reappear on
                restore.
              </>
            )}
          </p>
        )}
        <p className="text-center text-xs leading-4 text-ink-500">
          {batch.batchCode} · {formatBatchDay(batch.startDay)} – {formatBatchDay(batch.endDay)}
        </p>
      </div>
    </ConfirmDialog>
  );
}
