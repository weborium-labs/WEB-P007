import { apiClient } from '../api/apiClient';
import { useAuthStore } from '../store/auth.store';

/**
 * Profile data for the signed-in user (`/users/me`).
 *
 * The server response is the source of truth for editable fields and for
 * provider status (`providers.password` / `providers.google` are derived
 * server-side from the stored credentials, never from the legacy authType).
 */
export interface UserProfile {
  id: string;
  email: string;
  username: string;
  role: 'INTERN' | 'HR' | 'GPM' | 'ADMIN';
  photoUrl: string | null;
  batchId: string | null;
  isEmailVerified: boolean;
  verificationStatus: string;
  phone: string | null;
  dob: string | null;
  universityName: string | null;
  createdAt: string;
  providers: {
    password: boolean;
    google: boolean;
  };
}

interface ProfileResponse {
  data: UserProfile;
  message: string;
}

export async function getProfile(signal?: AbortSignal) {
  const { data } = await apiClient.get<ProfileResponse>('/users/me', { signal });

  return data.data;
}

export interface UpdateProfilePayload {
  username?: string;
  phone?: string;
  dob?: string;
  universityName?: string;
  photoUrl?: string | null;
}

export async function updateProfile(payload: UpdateProfilePayload) {
  const { data } = await apiClient.patch<ProfileResponse>('/users/me', payload);

  return data.data;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export async function changePassword(payload: ChangePasswordPayload) {
  const { data } = await apiClient.post('/users/me/password', payload);

  return data;
}

export interface SetPasswordPayload {
  email: string;
  password: string;
  confirmPassword: string;
}

export async function setupPassword(payload: SetPasswordPayload) {
  const { data } = await apiClient.post<ProfileResponse>('/users/me/password/setup', payload);

  return data.data;
}

/**
 * Starts the Google account-linking flow: the backend returns a signed,
 * nonce-bound `state`. The caller then hands the browser to
 * `GET /auth/google?state=...`, which runs the normal OAuth consent redirect.
 */
export async function initGoogleLink() {
  const { data } = await apiClient.post<{ data: { state: string } }>('/users/me/google/link/init');

  return data.data;
}

/**
 * Keeps the auth-store user in step after a profile edit (e.g. a new photo
 * URL shown in the top bar) without a second network round-trip.
 */
export function syncAuthUser(profile: UserProfile) {
  const { accessToken, setAuth } = useAuthStore.getState();

  if (!accessToken) return;

  setAuth(
    {
      id: profile.id,
      email: profile.email,
      username: profile.username,
      role: profile.role,
      photoUrl: profile.photoUrl,
      batchId: profile.batchId,
      isEmailVerified: profile.isEmailVerified,
      verificationStatus: profile.verificationStatus,
    },
    accessToken,
  );
}
