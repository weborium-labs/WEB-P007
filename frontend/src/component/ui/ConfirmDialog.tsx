import { useEffect, useRef, type ReactNode } from 'react';

import Button from '../Button';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  /** Extra content between the description and the actions. */
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Drives the confirm button's busy state and blocks duplicate submits. */
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Shared confirmation dialog.
 *
 * Shell mirrors the OTP / set-password modals in Signup, Login and Profile
 * (same overlay, 414px card, typography and input-scale buttons), so it
 * reads as part of the original IMS design in both themes. Every colour
 * class is a theme token — no hardcoded colours.
 *
 * Escape and the Cancel/✕ buttons close it; while `loading` is true the
 * dialog cannot be dismissed mid-request.
 */
export default function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  loading = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  // Move focus to the confirm action when the dialog opens (the same DOM
  // sync rule as the OTP dialog's first-digit focus).
  useEffect(() => {
    if (open) {
      confirmRef.current?.focus();
    }
  }, [open]);

  // Escape closes, but never while a request is in flight.
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loading) {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 px-4 py-6" role="presentation">
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={description ? 'confirm-dialog-description' : undefined}
        className="relative w-full max-w-[414px] rounded-[20px] border border-line-soft bg-surface px-7 py-8 shadow-[0_14px_44px_rgba(20,27,42,0.12)] sm:px-9"
      >
        <button
          type="button"
          aria-label="Close dialog"
          onClick={onClose}
          disabled={loading}
          className="absolute right-4 top-4 rounded-lg p-1 text-ink-500 hover:bg-grey-50 hover:text-ink disabled:opacity-60"
        >
          ✕
        </button>

        <h2
          id="confirm-dialog-title"
          className="text-center font-sans text-[20px] font-semibold leading-6 tracking-[-0.02em] text-ink"
        >
          {title}
        </h2>

        {description ? (
          <p id="confirm-dialog-description" className="mt-1 text-center text-[13px] leading-5 text-ink-600">
            {description}
          </p>
        ) : null}

        {children ? <div className="mt-4">{children}</div> : null}

        <div className="mt-6 flex flex-col gap-2.5">
          <Button ref={confirmRef} fullWidth loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
          <Button variant="outline" fullWidth disabled={loading} onClick={onClose}>
            {cancelLabel}
          </Button>
        </div>
      </section>
    </div>
  );
}
