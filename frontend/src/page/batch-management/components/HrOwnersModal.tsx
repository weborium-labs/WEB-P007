import { useEffect, useMemo, useState, type FormEvent } from 'react';

import Button from '../../../component/Button';
import SearchInput from '../../../component/ui/SearchInput';
import { searchHrCandidates } from '../../../services/batch.service';
import { getApiErrorMessage } from '../../../services/onboarding.service';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import type {
  AssignHrPayload,
  BatchHrCandidate,
  BatchHrUser,
  BatchStaffView,
} from '../../../types/batch.types';

interface HrOwnersModalProps {
  /** The batch whose owner set is being replaced (provides the current owners). */
  batch: BatchStaffView;
  /** Full replacement — called with the complete new id list on save. */
  onAssign: (batchId: string, payload: AssignHrPayload) => Promise<void>;
  /** Called only after a successful save — the modal closes itself then. */
  onClose: () => void;
}

const LABEL_CLASS = 'mb-1.5 block text-[13px] font-medium text-ink-700';
const MAX_HR_OWNERS = 20;
/** Same debounce as the batch list search (and the UsersPage search). */
const SEARCH_DEBOUNCE_MS = 400;

/**
 * HR-owner assignment dialog.
 *
 * Type-ahead over `GET /batch/hr-candidates` (active HR users matched on
 * username or email), committing through `PUT /batch/:batchId/hr` — the
 * backend does a full replace, so the save always sends the complete
 * selected set.
 *
 * The shell mirrors `BatchFormModal` (same overlay, 414px card, typography
 * and controls). Search results are debounced and each keystroke aborts the
 * previous request, so a slow older response can never overwrite a newer
 * one. The parent renders this conditionally, which resets all local state
 * on every open.
 *
 * While a request is in flight the dialog cannot be dismissed, so a double
 * submit is impossible; on failure the message appears inline and nothing
 * the user selected is lost.
 */
export default function HrOwnersModal({ batch, onAssign, onClose }: HrOwnersModalProps) {
  const [selected, setSelected] = useState<BatchHrUser[]>(() => batch.hr);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<BatchHrCandidate[]>([]);
  /** Last query whose request settled — compared, never set mid-effect. */
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  /** Failure tagged with the query it belongs to, so a stale one never shows. */
  const [failure, setFailure] = useState<{ query: string; message: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const isSearching = loadedQuery !== debouncedQuery;
  const searchError = failure && failure.query === debouncedQuery ? failure.message : null;
  const selectedIds = useMemo(() => new Set(selected.map((owner) => owner.id)), [selected]);
  const initialIds = useMemo(() => new Set(batch.hr.map((owner) => owner.id)), [batch.hr]);

  // The set is what matters: add/remove only, never an edit of an existing id.
  const isDirty =
    selected.length !== batch.hr.length || selected.some((owner) => !initialIds.has(owner.id));
  const atLimit = selected.length >= MAX_HR_OWNERS;

  // Type-ahead: one in-flight request per settled query, cancelled on change.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    searchHrCandidates(debouncedQuery, controller.signal)
      .then((response) => {
        if (!active) return;
        setResults(response.users);
        setLoadedQuery(debouncedQuery);
        // A later success for this query supersedes any earlier failure.
        setFailure(null);
      })
      .catch((error: unknown) => {
        // An aborted request is superseded, not a failure.
        if (active && !controller.signal.aborted) {
          setFailure({
            query: debouncedQuery,
            message: getApiErrorMessage(error, 'Couldn’t search HR users.'),
          });
          setLoadedQuery(debouncedQuery);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [debouncedQuery]);

  // Escape closes, but never while a request is in flight (ConfirmDialog's rule).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, onClose]);

  const addOwner = (user: BatchHrCandidate) => {
    if (isSubmitting || atLimit || selectedIds.has(user.id)) return;
    setSelected((current) => [...current, user]);
    setFormError(null);
  };

  const removeOwner = (userId: string) => {
    if (isSubmitting) return;
    setSelected((current) => current.filter((owner) => owner.id !== userId));
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Duplicate-submit and no-change guards both live here.
    if (isSubmitting || !isDirty) return;

    setIsSubmitting(true);
    setFormError(null);
    try {
      await onAssign(batch.id, { hrIds: selected.map((owner) => owner.id) });
      onClose();
    } catch (error) {
      setFormError(getApiErrorMessage(error, 'Something went wrong. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const available = results.filter((user) => !selectedIds.has(user.id));
  const showEmpty =
    !isSearching && !searchError && available.length === 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 px-4 py-6" role="presentation">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="hr-owners-title"
        className="relative flex max-h-full w-full max-w-[414px] flex-col overflow-y-auto rounded-[20px] border border-line-soft bg-surface px-7 py-8 shadow-[0_14px_44px_rgba(20,27,42,0.12)] sm:px-9"
      >
        <button
          type="button"
          aria-label="Close modal"
          onClick={onClose}
          disabled={isSubmitting}
          className="absolute right-4 top-4 rounded-lg p-1 text-ink-500 hover:bg-grey-50 hover:text-ink disabled:opacity-60"
        >
          ✕
        </button>

        <h2
          id="hr-owners-title"
          className="text-center font-sans text-[20px] font-semibold leading-6 tracking-[-0.02em] text-ink"
        >
          Manage HR owners
        </h2>
        <p className="mt-1 text-center text-[13px] leading-5 text-ink-600">
          Search by username or email to add owners of {batch.batchCode}.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-4">
          <div>
            <span className={LABEL_CLASS}>
              Selected owners ({selected.length}/{MAX_HR_OWNERS})
            </span>
            {selected.length === 0 ? (
              <p className="rounded-lg border border-grey-50 bg-grey-25 px-3.5 py-2.5 text-sm text-ink-500">
                No HR owner yet — search below to add one.
              </p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {selected.map((owner) => (
                  <li key={owner.id}>
                    <span className="flex items-center gap-1.5 rounded-full border border-line bg-grey-25 py-1 pl-3 pr-1.5 text-sm text-ink">
                      {owner.username}
                      <button
                        type="button"
                        aria-label={`Remove ${owner.username}`}
                        onClick={() => removeOwner(owner.id)}
                        disabled={isSubmitting}
                        className="flex size-6 items-center justify-center rounded-full text-ink-400 outline-none transition-colors hover:bg-grey-100 hover:text-ink focus-visible:ring-2 focus-visible:ring-ink/30 disabled:opacity-60"
                      >
                        ✕
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {atLimit && (
              <p className="mt-1.5 text-left text-xs text-ink-500">
                A batch can have at most {MAX_HR_OWNERS} HR owners.
              </p>
            )}
          </div>

          <div>
            <SearchInput
              value={query}
              onChange={setQuery}
              label="Search HR users"
              placeholder="Search username or email…"
            />
          </div>

          {searchError ? (
            <p role="alert" className="text-left text-xs text-bad">
              {searchError}
            </p>
          ) : isSearching ? (
            <p className="text-left text-xs text-ink-500" aria-live="polite">
              Searching…
            </p>
          ) : showEmpty ? (
            <p className="text-left text-xs text-ink-500">
              {debouncedQuery
                ? `No HR users match “${debouncedQuery}”.`
                : 'No active HR users found.'}
            </p>
          ) : (
            <ul className="flex max-h-44 flex-col gap-1.5 overflow-y-auto pr-1">
              {available.map((user) => (
                <li key={user.id}>
                  <button
                    type="button"
                    onClick={() => addOwner(user)}
                    disabled={isSubmitting || atLimit}
                    className="flex w-full flex-col items-start gap-0.5 rounded-lg border border-grey-50 bg-surface px-3.5 py-2.5 text-left outline-none transition-colors hover:border-brand hover:bg-grey-25 focus-visible:ring-2 focus-visible:ring-brand/30 disabled:opacity-60"
                  >
                    <span className="truncate text-sm font-medium leading-5 text-ink">{user.username}</span>
                    <span className="truncate text-xs leading-4 text-ink-500">{user.email}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {formError && (
            <p role="alert" className="text-left text-xs text-bad">
              {formError}
            </p>
          )}

          {!isDirty && (
            <p className="text-left text-xs text-ink-500">No changes to save yet.</p>
          )}

          <div className="flex flex-wrap justify-end gap-3 pt-1">
            <Button variant="outline" size="md" disabled={isSubmitting} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="md"
              disabled={!isDirty}
              loading={isSubmitting}
              loadingLabel="Saving…"
            >
              Save owners
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
