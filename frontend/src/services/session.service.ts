import { apiClient } from '../api/apiClient';

/**
 * Device/session management API (`/auth/sessions`, `/auth/logout-all`).
 *
 * The backend returns safe display fields only — never tokens or hashes —
 * and flags the caller's own session with `isCurrent`.
 */
export interface ActiveSession {
  id: string;
  deviceName: string;
  browser: string;
  os: string;
  deviceType: string;
  /** Masked server-side (last octet dropped). Informational only. */
  ipAddress: string | null;
  createdAt: string;
  lastActiveAt: string;
  isCurrent: boolean;
}

interface SessionListResponse {
  data: {
    sessions: ActiveSession[];
  };
  message: string;
}

interface SessionDetailResponse {
  data: {
    session: ActiveSession;
  };
  message: string;
}

interface RevokeSessionResponse {
  data: {
    revoked: boolean;
    /** True when the revoked session was this device (cookie already cleared). */
    wasCurrent: boolean;
  };
  message: string;
}

/** Lists the caller's active sessions, newest activity first. */
export async function getSessions(signal?: AbortSignal) {
  const { data } = await apiClient.get<SessionListResponse>('/auth/sessions', { signal });

  return data.data.sessions;
}

/** Retrieves one of the caller's sessions (404 for other users' sessions). */
export async function getSession(sessionId: string, signal?: AbortSignal) {
  const { data } = await apiClient.get<SessionDetailResponse>(
    `/auth/sessions/${encodeURIComponent(sessionId)}`,
    { signal },
  );

  return data.data.session;
}

/** Revokes one session. The current device's cookie is cleared by the backend. */
export async function revokeSession(sessionId: string) {
  const { data } = await apiClient.delete<RevokeSessionResponse>(
    `/auth/sessions/${encodeURIComponent(sessionId)}`,
  );

  return data.data;
}

/**
 * Revokes every session, including this device (tokenVersion bump).
 * The caller clears local auth state and redirects to login.
 */
export async function logoutAllDevices() {
  const { data } = await apiClient.post('/auth/logout-all');

  return data;
}
