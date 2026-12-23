import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore, type AuthUser } from '../store/auth.store';
import { decryptApiResponse , encryptApiRequest } from '../lib/crypto';

const ENC_KEY = import.meta.env.VITE_PAYLOAD_ENCRYPTION_KEY as string | undefined;

const isEncryptedEnvelope = (
  data: unknown,
): data is { encrypted: true; payload: { iv: string; tag: string; data: string } } => {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Record<string, unknown>;
  if (candidate.encrypted !== true || !candidate.payload || typeof candidate.payload !== 'object') {
    return false;
  }
  const payload = candidate.payload as Record<string, unknown>;
  return (
    typeof payload.iv === 'string' &&
    typeof payload.tag === 'string' &&
    typeof payload.data === 'string'
  );
};

export interface ApiClientError {
  status?: number;
  message: string;
  code?: string;
  field?: string;
  email?: string;
}

interface BackendErrorEntry {
  code?: unknown;
  field?: unknown;
  path?: unknown;
  message?: unknown;
  email?: unknown;
}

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

apiClient.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = useAuthStore.getState().accessToken;
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  // Encrypt outgoing JSON bodies (skip FormData and already-encrypted retries)
  if (
    ENC_KEY &&
    config.data &&
    typeof config.data === 'object' &&
    !(config.data instanceof FormData) &&
    !isEncryptedEnvelope(config.data)
  ) {
    config.data = await encryptApiRequest(config.data, ENC_KEY);
  }

  return config;
});

interface RefreshResult {
  accessToken: string;
  user?: AuthUser;
}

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

export const refreshSession = (): Promise<RefreshResult> => performRefresh();

apiClient.interceptors.response.use(
  async (response) => {
    if (ENC_KEY && isEncryptedEnvelope(response.data)) {
      response.data = await decryptApiResponse(response.data.payload, ENC_KEY);
    }
    return response;
  },
  async (
    error: AxiosError<{
      message?: string;
      errors?: unknown;
    }>,
  ) => {
    // Decrypt encrypted error payloads BEFORE checking errors / message
    if (ENC_KEY && error.response && isEncryptedEnvelope(error.response.data)) {
      try {
        error.response.data = await decryptApiResponse(error.response.data.payload, ENC_KEY);
      } catch {
        // Leave original response data if decryption fails (e.g. key mismatch)
      }
    }

    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
    };

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/refresh') &&
      !originalRequest.url?.includes('/auth/access-token')
    ) {
      originalRequest._retry = true;
      try {
        const { accessToken } = await performRefresh();
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        if ((refreshError as ApiClientError | undefined)?.status !== undefined) {
          useAuthStore.getState().clearAuth();
        }
      }
    }

    const errors = error.response?.data?.errors;
    const structured = pickStructuredError(errors);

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