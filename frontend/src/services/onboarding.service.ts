import { apiClient } from '../api/apiClient';
import { MOCK_BATCH } from '../data/intern-dashboard.data';
import { validateDocumentFile } from '../lib/onboarding';
import type { BatchPreview, DocType, UploadDocumentPayload } from '../types/types';

/**
 * Onboarding data layer (batch lookup, join, access, document upload).
 *
 * `joinBatch`, `getInternAccess` and the document upload flow are live.
 * Only batch lookup still uses mock data while `USE_MOCK` is true.
 */
const USE_MOCK = true;

/** IMS document endpoints. */
const DOCUMENTS_BASE = '/documents';

/** Intern router: hosts both `/join-batch/:batchCode` and `/access`. */
const INTERN_BASE = '/intern';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type InternAccessStatus = 'NOT_ASSIGNED' | 'ARCHIVED' | 'ONGOING' | 'UPCOMING' | 'COMPLETED';

export interface InternAccessBatch {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  startDay: string;
  endDay: string;
}

export interface InternAccess {
  accessStatus: InternAccessStatus;
  canAccessDashboard: boolean;
  batch: InternAccessBatch | null;
}

export interface JoinedUser {
  id: string;
  email: string;
  username: string;
  batchId: string | null;
}

/** Raw axios error, or the already-unwrapped shapes an interceptor may reject with. */
type ApiErrorLike = {
  response?: { status?: number; data?: { message?: unknown } };
  status?: number;
  statusCode?: number;
  data?: { message?: unknown };
  message?: unknown;
};

/** Pulls the backend's `message` out of an API error, with a safe fallback. */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  const e = error as ApiErrorLike | null;
  const nested = e?.response?.data?.message ?? e?.data?.message;
  if (typeof nested === 'string' && nested) return nested;

  // Normalized `ApiClientError` from the apiClient interceptor: the backend
  // message sits at the top level, alongside its status. Axios' own top-level
  // message is generic, so it is only trusted when a status identifies the
  // error as a backend one (network failures carry no status → the fallback).
  const status = e?.status ?? e?.statusCode;
  if (typeof status === 'number' && typeof e?.message === 'string' && e.message) return e.message;

  return fallback;
}

/** HTTP status of an API error, or `undefined` when none can be found (e.g. network failure). */
export function getApiErrorStatus(error: unknown): number | undefined {
  const e = error as ApiErrorLike | null;
  return e?.response?.status ?? e?.status ?? e?.statusCode;
}

/** Resolves the batch for a code, or `null` when no batch matches (404). */
export async function lookupBatchByCode(code: string): Promise<BatchPreview | null> {
  if (USE_MOCK) {
    await sleep(1200);
    return code === MOCK_BATCH.code ? MOCK_BATCH : null;
  }

  // TODO(API): GET batch by code via `apiClient`; map a 404 to `return null`.
  throw new Error('TODO(API): lookupBatchByCode is not implemented.');
}

/**
 * POST /join-batch/:batchCode — links the signed-in intern to the batch.
 * Rejects with the backend status: 400 archived / missing code, 404 unknown code,
 * 409 already in a batch, 401/403 not an authenticated intern.
 */
export async function joinBatch(batchCode: string): Promise<JoinedUser> {
  const { data } = await apiClient.post<{ data: JoinedUser }>(
    `${INTERN_BASE}/join-batch/${encodeURIComponent(batchCode)}`,
  );

  return data.data;
}

/** GET /access — the intern's current batch assignment and dashboard access. */
export async function getInternAccess(): Promise<InternAccess> {
  const { data } = await apiClient.get<{ data: InternAccess }>(`${INTERN_BASE}/access`);

  return data.data;
}

export type DocumentStatus = 'NOT_SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED';

export interface DocumentState {
  uploaded: boolean;
  status: DocumentStatus;
}

/** GET /documents/me — one entry per onboarding document. */
export type DocumentOverview = Record<DocType, DocumentState>;

/** GET /documents/me — restores uploaded states after refresh or re-login. */
export async function getMyDocuments(): Promise<DocumentOverview> {
  const { data } = await apiClient.get<{ data: DocumentOverview }>(`${DOCUMENTS_BASE}/me`);

  return data.data;
}

/** `data` of POST /documents/upload-url. */
interface UploadUrlData {
  uploadId: string;
  uploadUrl: string;
  method: string;
  expiresIn: number;
  headers: Record<string, string>;
}

/** `data` of POST /documents/complete. */
interface CompleteUploadData {
  docType: DocType;
  status: DocumentStatus;
  uploaded: boolean;
}

/** Fallback copy per HTTP status when the backend sends no message of its own. */
const uploadFallback = (status: number | undefined): string => {
  if (status === undefined) return 'Network error. Check your connection and try again.';
  if (status === 403) return 'You do not have permission to upload documents.';
  if (status === 404) return 'The upload session was not found. Please try again.';
  if (status === 409) return 'This document is already being processed. Please try again in a moment.';
  if (status === 503) return 'Document storage is temporarily unavailable. Please try again shortly.';
  if (status >= 500) return 'The server could not process your document. Please try again.';
  return 'Upload failed. Please try again.';
};

/** Backend API failure → the message shown on the card (never raw internals). */
const documentApiError = (error: unknown, fallback?: string): Error => {
  const status = getApiErrorStatus(error);
  if (status === 401) return new Error('Your session has expired. Please log in again.');

  return new Error(getApiErrorMessage(error, fallback ?? uploadFallback(status)));
};

/**
 * Direct browser → R2 PUT via XMLHttpRequest (the UI reports its progress).
 *
 * Deliberately not `apiClient`: no IMS JWT, no cookies (`withCredentials` stays
 * off) — the presigned URL is the only authorization, and it is never logged.
 */
const putFileToR2 = (
  uploadUrl: string,
  method: string,
  contentType: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, uploadUrl, true);
    xhr.withCredentials = false;
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
        return;
      }

      // 403 is how S3-style stores reject an expired or mismatched signed URL.
      reject(
        new Error(
          xhr.status === 403
            ? 'The upload link expired before the file finished uploading. Please try again.'
            : 'The file could not be transferred to storage. Please try again.',
        ),
      );
    };

    xhr.onerror = () => reject(new Error('The upload was interrupted. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('The upload was interrupted. Please try again.'));

    xhr.send(file);
  });

/**
 * Document upload: validate → presigned URL → direct R2 PUT → completion.
 *
 * The document only counts as submitted once `POST /documents/complete`
 * confirms it; a successful PUT alone is never reported as success.
 */
export async function uploadDocument({
  docType,
  file,
  onProgress,
}: UploadDocumentPayload): Promise<{ docType: DocType; fileName: string; status: DocumentStatus }> {
  const problem = validateDocumentFile(file);
  if (problem) throw new Error(problem);

  // 1. Authenticated IMS call: get the short-lived presigned R2 URL.
  let upload: UploadUrlData;
  try {
    const { data } = await apiClient.post<{ data: UploadUrlData }>(`${DOCUMENTS_BASE}/upload-url`, {
      docType,
      contentType: file.type,
    });
    upload = data.data;
  } catch (error) {
    throw documentApiError(error);
  }

  // 2. Send the file straight to R2 — never through the IMS backend.
  await putFileToR2(upload.uploadUrl, upload.method, upload.headers['Content-Type'] ?? file.type, file, onProgress);

  // 3. Completion verifies the object and persists the document.
  try {
    const { data } = await apiClient.post<{ data: CompleteUploadData }>(`${DOCUMENTS_BASE}/complete`, {
      docType,
      uploadId: upload.uploadId,
    });

    return { docType, fileName: file.name, status: data.data.status };
  } catch (error) {
    const status = getApiErrorStatus(error);
    throw documentApiError(
      error,
      status === undefined
        ? 'The file reached storage but the submission was not confirmed. Check your connection and try again.'
        : undefined,
    );
  }
}