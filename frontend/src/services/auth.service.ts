import { apiClient } from '../api/apiClient';
import type { AuthUser } from '../store/auth.store';

/** Response envelope of the endpoints that establish a session. */
interface AuthResponse {
  data: {
    user: AuthUser;
    accessToken: string;
  };
  message: string;
}

/** Sign-up role choices mapped to the roles the backend accepts. */
const ROLE_MAP: Record<string, 'INTERN' | 'GPM'> = {
  Intern: 'INTERN',
  Group_manager: 'GPM',
};

export interface SignupPayload {
  email: string;
  fullName: string;
  password: string;
  confirmPassword: string;
  role: string;
}

export async function signup(payload: SignupPayload) {
  const { data } = await apiClient.post('/auth/signup', {
    email: payload.email,
    username: payload.fullName,
    password: payload.password,
    confirmPassword: payload.confirmPassword,
    role: ROLE_MAP[payload.role] || 'INTERN',
  });

  return data;
}

/** Verifies the sign-up OTP. On success the backend issues a full session. */
export async function verifyOtp(payload: { email: string; otp: string }) {
  const { data } = await apiClient.post<AuthResponse>('/auth/verify-otp', payload);

  return data.data;
}

export async function resendOtp(email: string) {
  const { data } = await apiClient.post('/auth/resend-otp', { email });

  return data;
}

export async function login(payload: { identifier: string; password: string }) {
  const { data } = await apiClient.post<AuthResponse>('/auth/login', payload);

  return data.data;
}

/**
 * Redeems the single-use OAuth authorization code from `/verify-token`.
 *
 * The backend never puts a reusable access token in the URL — this exchanges
 * the code for `{ accessToken, user }` and sets the HTTP-only refresh cookie
 * in the same response.
 */
export async function exchangeGoogleCode(code: string) {
  const { data } = await apiClient.post<AuthResponse>('/auth/google/exchange', { code });

  return data.data;
}

/**
 * Step 2b of the Google flow: submits the role a brand-new Google identity
 * picked on `/auth/google/role`. Returns a single-use `{ code }` that the
 * caller redeems through `/verify-token`.
 */
export async function googleSignup(payload: { pending: string; role: string }) {
  const { data } = await apiClient.post<{ data: { code: string } }>('/auth/google/signup', payload);

  return data.data;
}

/** Calls the logout endpoint; the caller clears the local session. */
export async function logout() {
  const { data } = await apiClient.post('/auth/logout');

  return data;
}

/**
 * Reload-time restore: asks the backend for the access token already stored
 * on the session behind the refresh cookie. Nothing is regenerated or
 * rotated here — a 401 means the caller should fall back to `refreshSession`.
 */
export async function getAccessToken() {
  const { data } = await apiClient.get<AuthResponse>('/auth/access-token');

  return data.data;
}

export async function forgotPassword(email: string) {
  const { data } = await apiClient.post('/auth/forgot-password', { email });

  return data;
}

export async function verifyResetOtp(payload: { email: string; otp: string }) {
  const { data } = await apiClient.post('/auth/verify-reset-otp', payload);

  return data;
}

export async function resetPassword(payload: {
  email: string;
  otp: string;
  newPassword: string;
  confirmPassword: string;
}) {
  const { data } = await apiClient.post('/auth/reset-password', payload);

  return data;
}
