import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import Button from './Button';
import Badge from './ui/Badge';
import ConfirmDialog from './ui/ConfirmDialog';
import EmptyState from './ui/EmptyState';
import { MonitorIcon, PhoneIcon } from './ui/icons';
import type { ApiClientError } from '../api/apiClient';
import { useAuthStore } from '../store/auth.store';
import {
  getSessions,
  logoutAllDevices,
  revokeSession,
  type ActiveSession,
} from '../services/session.service';

/**
 * "Active Sessions" section of `/profile`.
 *
 * Lists every live device session of the signed-in user with per-device
 * logout and a global logout-all action — each wired to the real
 * `/auth/sessions` and `/auth/logout-all` endpoints (no decorative
 * buttons). Styling reuses the profile card shell, shared Button/Badge/
 * EmptyState primitives and theme tokens, so it follows light/dark with
 * no extra rules.
 */

// Same shell as the cards on ProfilePage (kept local: the page does not
// export its class constants and this stays a leaf component).
const cardClass = 'rounded-2xl border border-line-soft bg-surface p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04)]';

type ConfirmTarget = { kind: 'session'; session: ActiveSession } | { kind: 'all' } | null;

const formatSignedIn = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

const formatLastActive = (iso: string): string => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60_000);

  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;

  return formatSignedIn(iso);
};

const isHandheld = (session: ActiveSession): boolean =>
  session.deviceType === 'Mobile' || session.deviceType === 'Tablet';

export default function ActiveSessions() {
  const navigate = useNavigate();
  const clearAuth = useAuthStore((s) => s.clearAuth);

  // `null` = still loading; `[]` = genuinely empty.
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const [loadError, setLoadError] = useState('');
  // Bumped by "Try again" to re-run the load effect.
  const [reloadKey, setReloadKey] = useState(0);

  // Inline feedback (no toast system in IMS — banners are the house pattern).
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false);

  // Synchronous double-submit guards: a fast double-click in the same tick
  // would otherwise pass the state-based checks.
  const revokeInFlight = useRef(false);
  const logoutAllInFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      try {
        const list = await getSessions(controller.signal);

        if (!cancelled) {
          setSessions(list);
          setLoadError('');
        }
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;

        const apiError = err as ApiClientError;
        setLoadError(apiError.message || 'Could not load your active sessions. Please try again.');
      }
    };

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadKey]);

  const dismissNotice = () => setNotice('');
  const dismissActionError = () => setActionError('');

  const closeConfirm = () => {
    if (revokingId || isLoggingOutAll) return;
    setConfirmTarget(null);
  };

  const handleConfirm = async () => {
    if (!confirmTarget) return;

    setActionError('');
    setNotice('');

    if (confirmTarget.kind === 'all') {
      if (logoutAllInFlight.current) return;
      logoutAllInFlight.current = true;
      setIsLoggingOutAll(true);

      try {
        // Backend revokes every session (including this one) and bumps the
        // token version, so all outstanding tokens die with it.
        await logoutAllDevices();
        setConfirmTarget(null);
        clearAuth();
        navigate('/auth/login', { replace: true });
      } catch (err) {
        setActionError((err as ApiClientError).message || 'Could not log out all devices. Please try again.');
        setConfirmTarget(null);
      } finally {
        setIsLoggingOutAll(false);
        logoutAllInFlight.current = false;
      }

      return;
    }

    const { session } = confirmTarget;

    if (revokeInFlight.current) return;
    revokeInFlight.current = true;
    setRevokingId(session.id);

    try {
      const result = await revokeSession(session.id);

      if (result.wasCurrent || session.isCurrent) {
        // This device was signed out: drop local state and go to login.
        setConfirmTarget(null);
        clearAuth();
        navigate('/auth/login', { replace: true });
        return;
      }

      // Another device: stay signed in here and drop the row from the list.
      setSessions((list) => (list ?? []).filter((item) => item.id !== session.id));
      setNotice('That device has been logged out.');
      setConfirmTarget(null);
    } catch (err) {
      setActionError((err as ApiClientError).message || 'Could not log out that device. Please try again.');
      setConfirmTarget(null);
    } finally {
      setRevokingId(null);
      revokeInFlight.current = false;
    }
  };

  const confirmTitle = confirmTarget?.kind === 'all' ? 'Log out from all devices?' : 'Log out this device?';

  const confirmDescription =
    confirmTarget?.kind === 'all'
      ? 'Every device, including this one, will be signed out of your IMS account. You will need to sign in again.'
      : confirmTarget?.kind === 'session'
        ? confirmTarget.session.isCurrent
          ? 'You will be signed out on this device and returned to the login page.'
          : `${confirmTarget.session.deviceName} will lose access to your IMS account. Your current device stays signed in.`
        : undefined;

  const confirmLabel = confirmTarget?.kind === 'all' ? 'Log out all devices' : 'Log out';

  return (
    <section className={`${cardClass} mt-6`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Active Sessions</h2>
          <p className="mt-1 text-sm text-ink-500">
            Manage the devices where your IMS account is currently signed in.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          loading={isLoggingOutAll}
          loadingLabel="Logging out…"
          onClick={() => setConfirmTarget({ kind: 'all' })}
        >
          Log out all devices
        </Button>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-bad-line-2 bg-bad-soft px-4 py-3"
        >
          <p className="text-sm font-medium text-bad-strong">{actionError}</p>
          <button
            type="button"
            onClick={dismissActionError}
            aria-label="Dismiss"
            className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-bad-strong hover:bg-bad-soft-2"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-ok-line bg-ok-soft px-4 py-3"
        >
          <p className="text-sm font-medium text-ok">{notice}</p>
          <button
            type="button"
            onClick={dismissNotice}
            aria-label="Dismiss"
            className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-ok hover:bg-ok-soft-2"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {loadError ? (
        <div className="mt-4 flex flex-col items-center gap-3 rounded-lg border border-line-soft px-4 py-8 text-center">
          <p role="alert" className="text-sm text-bad">
            {loadError}
          </p>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
            Try again
          </Button>
        </div>
      ) : sessions === null ? (
        <div className="mt-4 space-y-3" role="status" aria-label="Loading active sessions">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-3 rounded-lg border border-line-soft px-4 py-3">
              <div aria-hidden="true" className="size-9 shrink-0 animate-pulse rounded-lg bg-grey-50" />
              <div className="flex-1 space-y-2">
                <div aria-hidden="true" className="h-3.5 w-40 animate-pulse rounded bg-grey-50" />
                <div aria-hidden="true" className="h-3 w-56 animate-pulse rounded bg-grey-50" />
              </div>
            </div>
          ))}
          <span className="sr-only">Loading your active sessions</span>
        </div>
      ) : sessions.length === 0 ? (
        <div className="mt-2">
          <EmptyState
            title="No active sessions"
            description="Signed-in devices will appear here so you can manage them."
          />
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {sessions.map((session) => (
            <li key={session.id} className="flex items-start gap-3 rounded-lg border border-line-soft px-4 py-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-grey-50 text-ink-600"
              >
                {isHandheld(session) ? <PhoneIcon /> : <MonitorIcon />}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-medium text-ink">{session.deviceName}</p>
                  {session.isCurrent ? (
                    <Badge tone="ok" dot>
                      Current device
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-xs leading-5 text-ink-500">
                  {session.ipAddress ? `${session.ipAddress} · ` : ''}
                  Last active {formatLastActive(session.lastActiveAt)} · Signed in {formatSignedIn(session.createdAt)}
                </p>
              </div>

              {/* The current device has no per-row action — the global
                  "Log out all devices" covers it. */}
              {!session.isCurrent ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={revokingId === session.id}
                  loadingLabel="Logging out…"
                  onClick={() => setConfirmTarget({ kind: 'session', session })}
                >
                  Log out
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirmTarget !== null}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={confirmLabel}
        loading={revokingId !== null || isLoggingOutAll}
        onConfirm={() => void handleConfirm()}
        onClose={closeConfirm}
      />
    </section>
  );
}
