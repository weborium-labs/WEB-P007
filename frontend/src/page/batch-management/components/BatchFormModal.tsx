import { useEffect, useState, type FormEvent } from 'react';

import Button from '../../../component/Button';
import { getApiErrorMessage } from '../../../services/onboarding.service';
import {
  validateBatchForm,
  type BatchFormErrors,
  type BatchFormField,
  type BatchFormValues,
  type BatchStaffView,
  type CreateBatchPayload,
  type UpdateBatchPayload,
} from '../../../types/batch.types';

interface BatchFormModalProps {
  /** `null` = create mode; a batch = edit mode, prepopulated from its data. */
  batch: BatchStaffView | null;
  /** Create mode only — called with the full validated payload. */
  onCreate?: (payload: CreateBatchPayload) => Promise<void>;
  /** Edit mode only — called with only the fields that actually changed. */
  onUpdate?: (batchId: string, payload: UpdateBatchPayload) => Promise<void>;
  /** Called only after a successful mutation — the modal closes itself then. */
  onClose: () => void;
}

const LABEL_CLASS = 'mb-1.5 block text-[13px] font-medium text-ink-700';
const INPUT_CLASS =
  'w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-ink-400 focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-grey-50 disabled:text-ink-500';

/**
 * Create / edit batch form.
 *
 * The shell mirrors the OTP / set-password modals in Signup, Login and
 * Profile (same overlay, 414px card, typography and input styles). Field
 * rules come from the zod schemas mirroring the backend validator, so the
 * messages match what the server would send; the parent renders this
 * component conditionally, which resets all local state on every open.
 *
 * While a request is in flight the dialog cannot be dismissed, so a double
 * submit is impossible; on failure the message appears inline and the dialog
 * stays open (nothing the user typed is lost).
 */
export default function BatchFormModal({ batch, onCreate, onUpdate, onClose }: BatchFormModalProps) {
  const [values, setValues] = useState<BatchFormValues>(() =>
    batch
      ? { name: batch.name, startDate: batch.startDay, endDate: batch.endDay }
      : { name: '', startDate: '', endDate: '' },
  );
  const [errors, setErrors] = useState<BatchFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEdit = batch !== null;

  /** Only fields whose value actually differs from the stored batch. */
  const changed: UpdateBatchPayload = {};
  if (batch) {
    if (values.name.trim() !== batch.name) changed.name = values.name;
    if (values.startDate !== batch.startDay) changed.startDate = values.startDate;
    if (values.endDate !== batch.endDay) changed.endDate = values.endDate;
  }
  const isDirty = !batch || Object.keys(changed).length > 0;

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

  const setValue = (field: BatchFormField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    // Editing a field clears its error, like the Profile setup modal.
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const formErrors = validateBatchForm(values, isEdit ? 'edit' : 'create');
    setErrors(formErrors);
    setFormError(null);
    if (Object.keys(formErrors).length > 0) return;

    // No-change guard: an untouched edit never reaches the network.
    if (isEdit && !isDirty) return;

    setIsSubmitting(true);
    try {
      if (batch) {
        // Edit mode always passes `onUpdate` (guarded by construction).
        if (!onUpdate) return;
        await onUpdate(batch.id, changed);
      } else {
        // Create mode always passes `onCreate` (guarded by construction).
        if (!onCreate) return;
        await onCreate({ name: values.name, startDate: values.startDate, endDate: values.endDate });
      }
      onClose();
    } catch (error) {
      setFormError(getApiErrorMessage(error, 'Something went wrong. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const fieldError = (field: BatchFormField) =>
    errors[field] ? (
      <p role="alert" className="mt-1 text-left text-xs text-bad">
        {errors[field]}
      </p>
    ) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 px-4 py-6" role="presentation">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-form-title"
        className="relative w-full max-w-[414px] rounded-[20px] border border-line-soft bg-surface px-7 py-8 shadow-[0_14px_44px_rgba(20,27,42,0.12)] sm:px-9"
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
          id="batch-form-title"
          className="text-center font-sans text-[20px] font-semibold leading-6 tracking-[-0.02em] text-ink"
        >
          {isEdit ? 'Edit batch' : 'Create batch'}
        </h2>
        <p className="mt-1 text-center text-[13px] leading-5 text-ink-600">
          {isEdit
            ? `Update the name or schedule for ${batch.batchCode}.`
            : 'Name the batch and set its schedule — calendar days, end date not in the past.'}
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-3">
          <div>
            <label htmlFor="batch-name" className={LABEL_CLASS}>
              Batch name
            </label>
            <input
              id="batch-name"
              type="text"
              autoFocus
              autoComplete="off"
              maxLength={100}
              placeholder="e.g. B2 (June 2026)"
              value={values.name}
              onChange={(event) => setValue('name', event.target.value)}
              aria-invalid={Boolean(errors.name)}
              className={INPUT_CLASS}
            />
            {fieldError('name')}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="batch-start" className={LABEL_CLASS}>
                Start date
              </label>
              <input
                id="batch-start"
                type="date"
                value={values.startDate}
                onChange={(event) => setValue('startDate', event.target.value)}
                aria-invalid={Boolean(errors.startDate)}
                className={INPUT_CLASS}
              />
              {fieldError('startDate')}
            </div>

            <div>
              <label htmlFor="batch-end" className={LABEL_CLASS}>
                End date
              </label>
              <input
                id="batch-end"
                type="date"
                value={values.endDate}
                onChange={(event) => setValue('endDate', event.target.value)}
                aria-invalid={Boolean(errors.endDate)}
                className={INPUT_CLASS}
              />
              {fieldError('endDate')}
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-left text-xs text-bad">
              {formError}
            </p>
          )}

          {isEdit && !isDirty && (
            <p className="text-left text-xs text-ink-500">No changes to save yet.</p>
          )}

          <div className="flex flex-wrap justify-end gap-3 pt-1">
            <Button variant="outline" size="md" disabled={isSubmitting} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="md"
              disabled={isEdit && !isDirty}
              loading={isSubmitting}
              loadingLabel={isEdit ? 'Saving…' : 'Creating…'}
            >
              {isEdit ? 'Save changes' : 'Create batch'}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
