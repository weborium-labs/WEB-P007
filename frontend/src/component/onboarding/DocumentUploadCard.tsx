import { useRef, useState, type DragEvent } from 'react';
import { ACCEPT_ATTRIBUTE, validateDocumentFile } from '../../lib/onboarding';
import { uploadDocument, type DocumentState, type DocumentStatus } from '../../services/onboarding.service';
import type { OnboardingDocument } from '../../types/types';
import { useToast } from '../../context/ToastContext';
import { CheckIcon } from '../intern-dashboard/Icons';

/** Verification status copy shown on a submitted document. */
const STATUS_LABEL: Record<DocumentStatus, string> = {
  NOT_SUBMITTED: 'Submitted',
  PENDING: 'Pending review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected — upload a new copy',
};

interface DocumentUploadCardProps {
  document: OnboardingDocument;
  /** Server upload state (GET /documents/me); `undefined` while unknown. */
  state?: DocumentState;
  disabled?: boolean;
  onUploaded: (type: OnboardingDocument['type'], status: DocumentState['status']) => void;
}

/** Document-Upload states: disabled · default · drag-over · uploading · submitted · rejected · error. */
export default function DocumentUploadCard({
  document,
  state,
  disabled = false,
  onUploaded,
}: DocumentUploadCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Child enter/leave events fire constantly while dragging; count them to avoid flicker.
  const dragDepth = useRef(0);
  // State updates are async — this ref blocks a second upload in the same tick.
  const uploadInFlight = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const { addToast } = useToast();

  const rejected = state?.status === 'REJECTED';
  // Uploaded and not rejected: submitted for verification — no upload prompt.
  const submitted = state?.uploaded === true && !rejected;
  const statusLabel = state ? STATUS_LABEL[state.status] : '';
  const isUploaded = submitted || fileName !== null;
  const locked = disabled || isUploading || submitted;

  const handleFile = async (file: File | undefined) => {
    if (!file || locked || uploadInFlight.current) return;
    const problem = validateDocumentFile(file);
    if (problem) {
      addToast(problem, 'warning', undefined, 'File rejected');
      return;
    }

    setProgress(0);
    setFileName(null);
    uploadInFlight.current = true;
    setIsUploading(true);

    try {
      const result = await uploadDocument({ docType: document.type, file, onProgress: setProgress });
      setFileName(result.fileName);
      onUploaded(document.type, result.status);
      addToast(`${document.label} uploaded.`, 'success', undefined, 'Upload complete');
    } catch (err) {
      // A failed replacement keeps the previously uploaded state (it lives in `state`).
      addToast(
        err instanceof Error ? err.message : 'Upload failed. Please try again.',
        'error',
        5000,
        'Upload failed',
      );
    } finally {
      uploadInFlight.current = false;
      setIsUploading(false);
    }
  };

  const resetDrag = () => {
    dragDepth.current = 0;
    setIsDragging(false);
  };

  const onDragEnter = (e: DragEvent) => {
    e.preventDefault();
    if (locked || !e.dataTransfer.types.includes('Files')) return;
    dragDepth.current += 1;
    setIsDragging(true);
  };
  const onDragOver = (e: DragEvent) => e.preventDefault(); // required to allow dropping
  const onDragLeave = (e: DragEvent) => {
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    resetDrag();
    if (locked) return;
    const files = e.dataTransfer.files;
    if (files.length > 1) {
      addToast('Please upload one file at a time.', 'warning', undefined, 'One file at a time');
      return;
    }
    handleFile(files[0]);
  };

  const borderTone = rejected
    ? 'border-bad-line'
    : isUploaded
      ? 'border-ok-bright'
      : disabled
        ? 'border-ink-400'
        : 'border-line-mid';

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <button
        type="button"
        disabled={locked}
        aria-busy={isUploading}
        aria-label={submitted ? `${document.label}: ${statusLabel}` : `Upload ${document.label}`}
        onClick={() => inputRef.current?.click()}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`relative flex min-h-[152px] w-full flex-col items-center gap-6 overflow-hidden rounded-lg border border-dashed bg-surface px-6 py-8 font-inter transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/35 disabled:cursor-not-allowed ${borderTone} ${locked ? '' : 'cursor-pointer hover:bg-grey-25'}`}
      >
        <span className={`text-sm font-semibold leading-5 ${disabled ? 'text-ink-400' : 'text-ink'}`}>
          {submitted ? document.label : `Upload ${document.label}`}
        </span>

        {isUploading ? (
          <span
            className="flex w-full flex-col items-center gap-2"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span className="h-1.5 w-full overflow-hidden rounded-full bg-grey-50">
              <span
                className="block h-full rounded-full bg-brand transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            </span>
            <span className="text-xs font-medium leading-4 text-ink-400">Uploading… {progress}%</span>
          </span>
        ) : isUploaded ? (
          <span className="flex max-w-full flex-col items-center gap-1 text-ok-bright">
            <span className="flex max-w-full items-center gap-1.5">
              <CheckIcon width={16} height={16} />
              <span className="truncate text-xs font-medium leading-4">{fileName ?? 'Uploaded'}</span>
            </span>
            {statusLabel ? (
              <span className="max-w-full truncate text-xs font-medium leading-4 text-ink-400">{statusLabel}</span>
            ) : null}
          </span>
        ) : rejected ? (
          <span className="max-w-full truncate text-xs font-medium leading-4 text-bad">{STATUS_LABEL.REJECTED}</span>
        ) : (
          <span className="flex flex-col items-center gap-1 text-xs font-medium leading-4 text-ink-400">
            <span>JPG, PNG, PDF</span>
            <span>Maximum file size: 5MB</span>
          </span>
        )}

        {isDragging ? (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg border-[3px] border-dashed border-brand bg-blue-200 text-xs font-medium leading-4 text-ink dark:bg-brand-soft">
            Drop the file here!
          </span>
        ) : null}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
        tabIndex={-1}
        disabled={locked}
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = ''; // allow re-selecting the same file
        }}
      />
    </div>
  );
}
