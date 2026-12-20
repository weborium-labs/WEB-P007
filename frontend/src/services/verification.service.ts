import { apiClient } from '../api/apiClient';
import type { DocType } from '../types/types';

/** One document in the HR verification queue (backend shape). */
export interface VerificationDocument {
  id: string;
  docType: DocType;
  label: string;
  /** Stored R2 key — never rendered directly; previews use presigned URLs. */
  url: string | null;
  status: string;
  uploaded: boolean;
  verified: boolean;
  /** `pdf` → static card, `image` → presigned preview, null → not uploaded. */
  fileType: 'pdf' | 'image' | null;
}

export interface VerificationRequest {
  /** Intern user id — also the target of the review decision. */
  id: string;
  name: string;
  email: string;
  documents: VerificationDocument[];
}

export interface VerificationRequestsPage {
  total: number;
  page: number;
  limit: number;
  data: VerificationRequest[];
}

/**
 * Batch data shown in the verification header. The staff view of
 * `GET /batch/:batchId` includes the owning HRs and the member counts —
 * the plain `/batch/get-by-id/:batchId` row does not.
 */
export interface BatchOverview {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  /** HR owners of the batch (absent for public/INTERN views). */
  hr?: { id: string; username: string; email: string }[];
  /** `_count` of the batch: member totals. */
  counts?: { interns: number; teams: number };
}

/** GET /batch/:batchId — scoped staff view (HR owners + counts) for the header. */
export async function getBatchOverview(batchId: string): Promise<BatchOverview> {
  const { data } = await apiClient.get<{ data: BatchOverview }>(`/batch/${batchId}`);
  return data.data;
}

const DOCUMENTS_BASE = '/documents';

/** GET /documents/requests/:batchId — interns with pending documents. */
export async function getVerificationRequests(
  batchId: string,
  page: number,
  limit: number,
): Promise<VerificationRequestsPage> {
  const { data } = await apiClient.get<{ data: VerificationRequestsPage }>(
    `${DOCUMENTS_BASE}/requests/${batchId}`,
    { params: { page, limit } },
  );

  return data.data;
}

/**
 * PATCH /documents/users/:userId/review — approve or reject every uploaded
 * document of one intern. The HR UI says ACCEPTED/REJECTED while the API
 * contract is APPROVED/REJECTED, so the mapping lives here.
 */
export async function submitDocumentDecision(
  userId: string,
  decision: 'ACCEPTED' | 'REJECTED',
  reason?: string,
): Promise<void> {
  await apiClient.patch(`${DOCUMENTS_BASE}/users/${userId}/review`, {
    decision: decision === 'ACCEPTED' ? 'APPROVED' : 'REJECTED',
    ...(reason ? { reason } : {}),
  });
}

/** GET /documents/users/:userId/:docType/download-url — fresh presigned URL (60s). */
export async function getDocumentViewUrl(
  userId: string,
  docType: DocType,
): Promise<string> {
  const { data } = await apiClient.get<{ data: { downloadUrl: string } }>(
    `${DOCUMENTS_BASE}/users/${userId}/${docType}/download-url`,
  );

  return data.data.downloadUrl;
}
