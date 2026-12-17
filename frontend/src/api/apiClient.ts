import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore, type AuthUser } from '../store/auth.store';

/**
 * Normalized error shape every caller receives from `apiClient`.
 *
 * `code` and `field` come straight from the backend's structured `errors`
 * array (e.g. `{ code: "USERNAME_TAKEN", field: "username" }`) so components
 * can branch on meaning instead of matching message strings.
 */
export interface ApiClientError {
  status?: number;
  message: string;
  code?: string;
  field?: string;
  /**
   * Account email attached to a structured error (e.g. `EMAIL_NOT_VERIFIED`
   * after a correct-password login), so flows that verify against email can
   * proceed even when the user signed in with a username.
   */
  email?: string;
}

interface BackendErrorEntry {
  code?: unknown;
  field?: unknown;
  path?: unknown;
  message?: unknown;
  email?: unknown;
}

/** Application codes are SCREAMING_SNAKE_CASE; Zod issue codes are lower_snake. */
const APP_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;

const pickStructuredError = (errors: unknown): BackendErrorEntry | undefined => {
  if (!Array.isArray(errors)) return undefined;

  return errors.find(
    (entry): entry is BackendErrorEntry =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as BackendErrorEntry).code === 'string' &&
      APP_CODE_PATTERN.test((entry as BackendErrorEntry).code as string),
  );
};

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = useAuthStore.getState().accessToken;
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Refresh result shared by the interceptor and the bootstrap flow.
 * `user` is returned by the backend whenever it can resolve it.
 */
interface RefreshResult {
  accessToken: string;
  user?: AuthUser;
}

/**
 * Single-flight refresh.
 *
 * Several 401s can land in the same tick (parallel GETs after an access
 * token expires). They must share ONE `POST /auth/refresh` round-trip —
 * the backend rotates the refresh token on every refresh, so issuing
 * concurrent rotations from the same browser is exactly the race the
 * server's grace window exists to absorb, and it is avoidable here.
 */
let refreshInFlight: Promise<RefreshResult> | null = null;

const performRefresh = (): Promise<RefreshResult> => {
  if (!refreshInFlight) {
    refreshInFlight = apiClient
      .post<{ data: { accessToken: string; user?: RefreshResult['user'] } }>('/auth/refresh')
      .then(({ data }) => {
        const { accessToken, user } = data.data;

        if (user) {
          useAuthStore.getState().setAuth(user, accessToken);
        } else {
          useAuthStore.getState().setAccessToken(accessToken);
        }

        return { accessToken, user };
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }

  return refreshInFlight;
};

/** Explicit refresh used by `AuthInitializer` (shared with the interceptor). */
export const refreshSession = (): Promise<RefreshResult> => performRefresh();

apiClient.interceptors.response.use(
  (response) => response,
  async (
    error: AxiosError<{
      message?: string;
      errors?: unknown;
    }>,
  ) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
    };

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/refresh') &&
      // The bootstrap call handles its own refresh fallback explicitly —
      // an auto-refresh here would race with it on every page load.
      !originalRequest.url?.includes('/auth/access-token')
    ) {
      originalRequest._retry = true;
      try {
        const { accessToken } = await performRefresh();
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        // An HTTP status on the refresh itself means the session is really
        // gone. A network failure (no status) must NOT sign the user out —
        // the next request will simply retry.
        if ((refreshError as ApiClientError | undefined)?.status !== undefined) {
          useAuthStore.getState().clearAuth();
        }
      }
    }

    const errors = error.response?.data?.errors;
    const structured = pickStructuredError(errors);

    // Field-level validation message if present, else the top-level one.
    const fieldMessage = Array.isArray(errors) ? (errors[0] as BackendErrorEntry | undefined)?.message : undefined;
    const backendMessage =
      (typeof fieldMessage === 'string' ? fieldMessage : undefined) ||
      error.response?.data?.message ||
      error.message ||
      'Something went wrong. Please try again.';

    const status = error.response?.status;
    const structuredCode = typeof structured?.code === 'string' ? structured.code : undefined;
    const field =
      typeof structured?.field === 'string'
        ? structured.field
        : typeof structured?.path === 'string'
          ? structured.path
          : undefined;
    const email = typeof structured?.email === 'string' ? structured.email : undefined;

    // Back-compat shim: the OTP screens branch on `code === "OTP_INVALID"`,
    // but the backend reports OTP failures as plain 400s. Scope that legacy
    // signal to the two OTP endpoints only — every other 400 keeps its real
    // code (or none) instead of being mislabelled as an OTP failure.
    const url = originalRequest?.url ?? error.config?.url ?? '';
    const isOtpEndpoint = /\/auth\/(verify-otp|verify-reset-otp)$/.test(url);
    const code = structuredCode ?? (status === 400 && isOtpEndpoint ? 'OTP_INVALID' : undefined);

    return Promise.reject({
      message: backendMessage,
      status,
      code,
      field,
      email,
    } satisfies ApiClientError);
  },
);
