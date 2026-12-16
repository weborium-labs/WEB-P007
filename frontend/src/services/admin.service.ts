import { apiClient } from '../api/apiClient';
import {
  adminDashboardStatsSchema,
  adminUserListItemSchema,
  adminUserStatsSchema,
  listUsersParamsSchema,
  listUsersResponseSchema,
  updateUserPayloadSchema,
  type ListUsersParams,
  type UpdateUserPayload,
} from '../lib/admin.schemas';

/** Envelope produced by the backend's `ApiResponse`. */
interface ApiEnvelope<T> {
  data: T;
  message: string;
}

/** Paginated, searchable user directory. Params and response are validated. */
export async function listUsers(params: ListUsersParams, signal?: AbortSignal) {
  const validated = listUsersParamsSchema.parse(params);
  const { data } = await apiClient.get<ApiEnvelope<unknown>>('/admin/users', {
    params: validated,
    signal,
  });

  return listUsersResponseSchema.parse(data.data);
}

/** Full stats bundle for one user (detail page). */
export async function getUserStats(userId: string, signal?: AbortSignal) {
  const { data } = await apiClient.get<ApiEnvelope<unknown>>(`/admin/users/${encodeURIComponent(userId)}`, {
    signal,
  });

  return adminUserStatsSchema.parse(data.data);
}

/** Role / activation change. Returns the refreshed list-row representation. */
export async function updateUser(userId: string, payload: UpdateUserPayload) {
  // Client-side validation mirrors the backend schema so an empty
  // or malformed payload never leaves the browser.
  const body = updateUserPayloadSchema.parse(payload);
  const { data } = await apiClient.patch<ApiEnvelope<unknown>>(
    `/admin/users/${encodeURIComponent(userId)}`,
    body,
  );

  return adminUserListItemSchema.parse(data.data);
}

/** Aggregated counts behind the admin dashboard overview. */
export async function getDashboardStats(signal?: AbortSignal) {
  const { data } = await apiClient.get<ApiEnvelope<unknown>>('/admin/stats', { signal });

  return adminDashboardStatsSchema.parse(data.data);
}
