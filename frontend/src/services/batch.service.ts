import { apiClient } from "../api/apiClient";
import { getProfile } from "./profile.service";
import {
    assignHrSchema,
    batchInternsResponseSchema,
    batchStaffViewSchema,
    batchTeamsResponseSchema,
    batchesPageSchema,
    createBatchSchema,
    hrCandidatesParamsSchema,
    hrCandidatesResponseSchema,
    listBatchesParamsSchema,
    updateBatchSchema,
    type AssignHrPayload,
    type BatchInternsResponse,
    type BatchStaffView,
    type BatchTeamsResponse,
    type BatchesPage,
    type CreateBatchPayload,
    type HrCandidatesResponse,
    type ListBatchesParams,
    type UpdateBatchPayload,
} from "../types/batch.types";

export const getBatchDetails = async () => {
    try {
        const batchId = (await getProfile()).batchId
        const batchDetails = apiClient.get(`/batch/get-by-id/${batchId}`);
        return batchDetails
    } catch (error) {
        // 
    }
}

/* ------------------------------------------------------------------ */
/* Batch management (ADMIN / HR)                                        */
/*                                                                     */
/* Every call goes through the configured `apiClient` (auth header,     */
/* refresh interceptor, normalized `ApiClientError`) and parses the     */
/* response envelope with the mirrored zod schemas, so a malformed      */
/* payload fails here instead of inside a component.                    */
/* ------------------------------------------------------------------ */

/** Envelope produced by the backend's `ApiResponse`. */
interface ApiEnvelope<T> {
    data: T;
}

/** GET /batch — scoped, paginated list; search / status / sort run server-side. */
export async function getBatches(params: ListBatchesParams, signal?: AbortSignal): Promise<BatchesPage> {
    const validated = listBatchesParamsSchema.parse(params);
    const { data } = await apiClient.get<ApiEnvelope<unknown>>("/batch", { params: validated, signal });
    return batchesPageSchema.parse(data.data);
}

/** GET /batch/:batchId — staff view (HR owners + counts) for ADMIN/HR. */
export async function getBatchById(batchId: string, signal?: AbortSignal): Promise<BatchStaffView> {
    const { data } = await apiClient.get<ApiEnvelope<unknown>>(`/batch/${encodeURIComponent(batchId)}`, { signal });
    return batchStaffViewSchema.parse(data.data);
}

/** GET /teams?batchId= — the batch's teams with their members and counts. */
export async function getBatchTeams(batchId: string, signal?: AbortSignal): Promise<BatchTeamsResponse> {
    const { data } = await apiClient.get<ApiEnvelope<unknown>>("/teams", {
        params: { batchId, limit: 100 },
        signal,
    });
    return batchTeamsResponseSchema.parse(data.data);
}

/** GET /batch/:batchId/interns — every intern of the batch, team or not. */
export async function getBatchInterns(batchId: string, signal?: AbortSignal): Promise<BatchInternsResponse> {
    const { data } = await apiClient.get<ApiEnvelope<unknown>>(`/batch/${encodeURIComponent(batchId)}/interns`, { signal });
    return batchInternsResponseSchema.parse(data.data);
}

/** POST /batch — ADMIN/HR. `hrIds` is omitted; the server auto-assigns HR callers. */
export async function createBatch(payload: CreateBatchPayload): Promise<BatchStaffView> {
    const body = createBatchSchema.parse(payload);
    const { data } = await apiClient.post<ApiEnvelope<unknown>>("/batch", body);
    return batchStaffViewSchema.parse(data.data);
}

/** PATCH /batch/:batchId — partial update; the page sends only changed fields. */
export async function updateBatch(batchId: string, payload: UpdateBatchPayload): Promise<BatchStaffView> {
    const body = updateBatchSchema.parse(payload);
    const { data } = await apiClient.patch<ApiEnvelope<unknown>>(`/batch/${encodeURIComponent(batchId)}`, body);
    return batchStaffViewSchema.parse(data.data);
}

/** DELETE /batch/:batchId — archives the batch (soft delete, BAT-04). */
export async function deleteBatch(batchId: string): Promise<BatchStaffView> {
    const { data } = await apiClient.delete<ApiEnvelope<unknown>>(`/batch/${encodeURIComponent(batchId)}`);
    return batchStaffViewSchema.parse(data.data);
}

/** POST /batch/:batchId/restore — un-archives (ADMIN only, server-enforced). */
export async function restoreBatch(batchId: string): Promise<BatchStaffView> {
    const { data } = await apiClient.post<ApiEnvelope<unknown>>(`/batch/${encodeURIComponent(batchId)}/restore`);
    return batchStaffViewSchema.parse(data.data);
}

/**
 * GET /batch/hr-candidates — type-ahead over active HR users (ADMIN/HR).
 *
 * `signal` lets the search input cancel in-flight requests so a slow older
 * response can never overwrite a newer keystroke's results.
 */
export async function searchHrCandidates(
    search: string | undefined,
    signal?: AbortSignal,
): Promise<HrCandidatesResponse> {
    const params = hrCandidatesParamsSchema.parse({
        ...(search && search.trim() ? { search: search.trim() } : {}),
        limit: 10,
    });
    const { data } = await apiClient.get<ApiEnvelope<unknown>>("/batch/hr-candidates", { params, signal });
    return hrCandidatesResponseSchema.parse(data.data);
}

/** PUT /batch/:batchId/hr — full replacement of the owner set (ADMIN/HR). */
export async function setBatchHr(batchId: string, payload: AssignHrPayload): Promise<BatchStaffView> {
    const body = assignHrSchema.parse(payload);
    const { data } = await apiClient.put<ApiEnvelope<unknown>>(
        `/batch/${encodeURIComponent(batchId)}/hr`,
        body,
    );
    return batchStaffViewSchema.parse(data.data);
}