import { useEffect, useRef, type ReactNode } from 'react';
import { refreshSession, type ApiClientError } from '../api/apiClient';
import { getAccessToken } from '../services/auth.service';
import { useAuthStore } from '../store/auth.store';

/**
 * Restores the session once on application load.
 *
 * Strategy (no token regeneration on a normal reload):
 *  1. `GET /auth/access-token` returns the *existing* access token stored
 *     for the refresh cookie's session — nothing is minted or rotated.
 *  2. Only when that answers 401 (expired/absent stored token) do we fall
 *     back to `POST /auth/refresh`, which rotates the refresh token and
 *     mints a new access token.
 *  3. Network failures (no HTTP status) never sign the user out.
 *
 * StrictMode-safe: a `useRef` guard makes this run at most once per mount
 * tree, and `refreshSession` is single-flight across the whole app.
 */
export function AuthInitializer({ children }: { children: ReactNode }) {
  const initialized = useRef(false);
  const setAuth = useAuthStore((s) => s.setAuth);
  const setAccessToken = useAuthStore((s) => s.setAccessToken);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const setBootstrapping = useAuthStore((s) => s.setBootstrapping);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const restoreSession = async () => {
      try {
        // Browser automatically sends the httpOnly refreshToken cookie.
        const { accessToken, user } = await getAccessToken();

        if (user) {
          setAuth(user, accessToken);
        } else {
          setAccessToken(accessToken);
        }
      } catch (err) {
        const status = (err as ApiClientError).status;

        if (status === 401) {
          // No usable stored token: rotate through refresh (also updates
          // the store, including the user when the backend returns one).
          try {
            await refreshSession();
          } catch (refreshError) {
            // Only a real HTTP rejection means "logged out". A network
            // blip leaves the app unauthenticated-but-not-cleared so a
            // later request can still recover the session.
            if ((refreshError as ApiClientError).status !== undefined) {
              clearAuth();
            }
          }
        }
        // Non-401 (network/server hiccup): keep state, do not sign out.
      } finally {
        setBootstrapping(false);
      }
    };

    void restoreSession();
  }, [setAuth, setAccessToken, clearAuth, setBootstrapping]);

  return <>{children}</>;
}
