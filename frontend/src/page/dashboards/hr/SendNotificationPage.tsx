import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';

import Badge from '../../../component/ui/Badge';
import Button from '../../../component/Button';
import Dropdown from '../../../component/ui/Dropdown';
import EmptyState from '../../../component/ui/EmptyState';
import PageHeader from '../../../component/ui/PageHeader';
import SearchInput from '../../../component/ui/SearchInput';
import { useToast } from '../../../context/ToastContext';
import { getApiErrorMessage } from '../../../services/onboarding.service';
import { getBatchInterns, getBatchTeams, getBatches } from '../../../services/batch.service';
import { sendBulkNotification } from '../../../services/notification.service';
import {
  validateNotificationForm,
  type NotificationAudienceType,
  type NotificationFormErrors,
  type NotificationFormValues,
} from '../../../types/notification.types';
import type { BatchIntern, BatchStaffView, BatchTeam } from '../../../types/batch.types';

const LABEL_CLASS = 'mb-1.5 block text-[13px] font-medium text-ink-700';
const INPUT_CLASS =
  'w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-ink-400 focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-grey-50 disabled:text-ink-500';
const CARD_CLASS =
  'rounded-2xl border border-grey-50 bg-surface p-5 shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)] sm:p-6';
const PAGE_CLASS =
  '@container flex min-h-screen flex-col gap-6 bg-grey-25 pb-8 pl-4 pr-4 pt-6 font-inter sm:pl-10 sm:pr-[34px] sm:pt-8';

/**
 * Result of loading one batch-scoped list. The `batchId` travels with the
 * data so a response for a batch the user has already left can never render
 * under the new batch: while `result.batchId !== batchId` the picker shows
 * its loading state instead. This also keeps every `setState` inside the
 * effect in an async callback (no synchronous state writes in effects).
 */
interface ScopedList<T> {
  batchId: string;
  items: T;
  error: string | null;
}

/**
 * `assigned` — the HR composer: the pickers show only the batches linked to
 * the signed-in HR. `all` — the admin composer: every batch in the system,
 * archived included (the server only honours the `archived` filter for
 * admins). Either way nothing is filtered client-side; the scope comes from
 * the server.
 */
export type NotificationScope = 'assigned' | 'all';

interface SendNotificationPageProps {
  scope?: NotificationScope;
}

/**
 * Notification composer (HR + admin).
 *
 * The server already scopes every audience: `GET /batch` returns only the
 * batches assigned to the signed-in HR (or all of them for an admin), `GET /
 * teams` and `GET /batch/:id/ interns` inherit that scope, and `POST /
 * notifications/bulk` re-checks it — so the pickers here show exactly what
 * the sender may reach, and nothing is filtered client-side. A user with no
 * team is still listable (and notifiable) because the individual audience is
 * keyed on batch membership, not teams.
 *
 * Three audiences: the whole batch, one team inside it, or one person. The
 * summary line stays descriptive on purpose — the real recipient count comes
 * back from the server (`createdCount`) and is only ever shown after a send.
 */
export default function SendNotificationPage({ scope = 'assigned' }: SendNotificationPageProps) {
  const isUnscoped = scope === 'all';
  const { addToast } = useToast();

  // Batch picker — server-scoped to this sender (their batches for HR,
  // every batch for an admin).
  const [batches, setBatches] = useState<BatchStaffView[]>([]);
  const [areBatchesLoading, setAreBatchesLoading] = useState(true);
  const [batchesError, setBatchesError] = useState<string | null>(null);
  const [batchReloadKey, setBatchReloadKey] = useState(0);
  const [batchId, setBatchId] = useState('');

  // Audience + selection. Team/intern lists are keyed by the batch they
  // were fetched for (see ScopedList).
  const [audience, setAudience] = useState<NotificationAudienceType>('BATCH');
  const [teamsResult, setTeamsResult] = useState<ScopedList<BatchTeam[]> | null>(null);
  const [internsResult, setInternsResult] = useState<ScopedList<BatchIntern[]> | null>(null);
  const [teamId, setTeamId] = useState('');
  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState('');

  // Compose form.
  const [values, setValues] = useState<NotificationFormValues>({ title: '', message: '', link: '' });
  const [errors, setErrors] = useState<NotificationFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  /* --------------------------- data loading --------------------------- */

  useEffect(() => {
    let cancelled = false;

    // `include` reaches every batch, archived ones too — the server applies
    // the filter for admins only, and ignores it for HR (who can only ever
    // see their own active batches anyway).
    getBatches({
      page: 1,
      limit: 100,
      archived: isUnscoped ? 'include' : 'exclude',
      sortBy: 'startDate',
      order: 'desc',
    })
      .then((page) => {
        if (cancelled) return;
        setBatches(page.items);
        // Preselect the first batch so the pickers below are usable at once.
        if (page.items.length > 0) setBatchId((current) => current || page.items[0].id);
      })
      .catch((error) => {
        if (!cancelled) setBatchesError(getApiErrorMessage(error, 'Failed to load your batches'));
      })
      .finally(() => {
        if (!cancelled) setAreBatchesLoading(false);
      });

    return () => { cancelled = true; };
  }, [batchReloadKey, isUnscoped]);

  // Teams + interns of the picked batch. Both are fetched together so the
  // audience switch never waits on the network; results are tagged with the
  // batch they belong to, so a stale response is ignored rather than rendered.
  useEffect(() => {
    if (!batchId) return;
    let cancelled = false;
    const controller = new AbortController();

    getBatchTeams(batchId, controller.signal)
      .then((res) => {
        if (!cancelled) setTeamsResult({ batchId, items: res.teams, error: null });
      })
      .catch((error) => {
        if (!cancelled) {
          setTeamsResult({ batchId, items: [], error: getApiErrorMessage(error, 'Failed to load teams') });
        }
      });

    getBatchInterns(batchId, controller.signal)
      .then((res) => {
        if (!cancelled) setInternsResult({ batchId, items: res.interns, error: null });
      })
      .catch((error) => {
        if (!cancelled) {
          setInternsResult({ batchId, items: [], error: getApiErrorMessage(error, 'Failed to load interns') });
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [batchId]);

  /** Picking a new batch invalidates every selection made for the old one. */
  const handleBatchChange = (nextBatchId: string) => {
    setBatchId(nextBatchId);
    setTeamId('');
    setUserId('');
    setSearch('');
    setFormError(null);
  };

  /* ----------------------------- derived ------------------------------ */

  const batch = batches.find((item) => item.id === batchId) ?? null;

  const scoped = <T,>(result: ScopedList<T[]> | null): { items: T[]; error: string | null; loading: boolean } =>
    result && result.batchId === batchId
      ? { items: result.items, error: result.error, loading: false }
      : { items: [], error: null, loading: batchId !== '' };

  const teamsScope = scoped<BatchTeam>(teamsResult);
  const internsScope = scoped<BatchIntern>(internsResult);
  const teams = teamsScope.items;
  const interns = internsScope.items;

  const team = teams.find((item) => item.id === teamId) ?? null;
  const intern = interns.find((item) => item.id === userId) ?? null;

  const filteredInterns = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return interns;
    return interns.filter(
      (item) =>
        item.username.toLowerCase().includes(needle) ||
        item.email.toLowerCase().includes(needle),
    );
  }, [interns, search]);

  const audienceOptions = useMemo(
    () => [
      { value: 'BATCH' as const, label: 'Entire batch', hint: 'Every active intern in the batch' },
      { value: 'TEAM' as const, label: 'Team', hint: 'Every active intern in one team' },
      { value: 'USER' as const, label: 'Individual', hint: 'A single person in the batch' },
    ],
    [],
  );

  const teamOptions = useMemo(
    () => teams.map((item) => ({ value: item.id, label: `${item.name} (${item._count.interns})` })),
    [teams],
  );

  /** Descriptive pre-send line — the real count comes back from the server. */
  const summary =
    audience === 'BATCH'
      ? batch
        ? `Every active intern in ${batch.name} will receive this notification.`
        : null
      : audience === 'TEAM'
        ? team && batch
          ? `Every active intern in ${team.name} (${batch.name}) will receive this notification.`
          : null
        : intern
          ? `${intern.username} (${intern.email}) will receive this notification.`
          : null;

  /* ----------------------------- actions ------------------------------ */

  const setValue = (field: keyof NotificationFormValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Duplicate-submit guard: a second click while in flight is a no-op.
    if (isSending) return;

    const formErrors = validateNotificationForm(values);
    setErrors(formErrors);
    setFormError(null);
    if (Object.keys(formErrors).length > 0) return;

    const selectedAudience =
      audience === 'BATCH'
        ? { type: 'BATCH' as const, batchId }
        : audience === 'TEAM'
          ? { type: 'TEAM' as const, teamId }
          : { type: 'USER' as const, userId };

    setIsSending(true);
    try {
      const result = await sendBulkNotification({
        audience: selectedAudience,
        title: values.title,
        message: values.message,
        ...(values.link.trim() ? { link: values.link.trim() } : {}),
      });
      addToast(
        `Notification sent to ${result.createdCount} recipient${result.createdCount === 1 ? '' : 's'}.`,
        'success',
      );
      // Clear the composer; the recipient pickers stay so a follow-up can be
      // sent to the same audience without re-selecting everything.
      setValues({ title: '', message: '', link: '' });
      setErrors({});
    } catch (error) {
      setFormError(getApiErrorMessage(error, 'Something went wrong. Please try again.'));
    } finally {
      setIsSending(false);
    }
  };

  /* ------------------------------ render ------------------------------ */

  const header = (
    <PageHeader
      title="Send notification"
      subtitle={
        isUnscoped
          ? 'Reach any batch, team or a single person.'
          : 'Reach your batches, teams or a single person.'
      }
    />
  );

  if (areBatchesLoading) {
    return (
      <main className={PAGE_CLASS}>
        {header}
        <div className="flex flex-col gap-4" aria-hidden="true">
          <div className="h-12 animate-pulse rounded-2xl bg-grey-50" />
          <div className="h-48 animate-pulse rounded-2xl bg-grey-50" />
        </div>
      </main>
    );
  }

  if (batchesError) {
    return (
      <main className={PAGE_CLASS}>
        {header}
        <section className={CARD_CLASS}>
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <p className="text-base font-semibold leading-6 text-ink">Couldn&rsquo;t load your batches</p>
            <p className="max-w-sm text-sm leading-5 text-ink-500">{batchesError}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                // Event handler, so resetting here (not in the effect) keeps
                // the effect free of synchronous state writes.
                setAreBatchesLoading(true);
                setBatchesError(null);
                setBatchReloadKey((key) => key + 1);
              }}
            >
              Try again
            </Button>
          </div>
        </section>
      </main>
    );
  }

  if (batches.length === 0) {
    return (
      <main className={PAGE_CLASS}>
        {header}
        <section className={CARD_CLASS}>
          <EmptyState
            title="No batches yet"
            description={
              isUnscoped
                ? 'Every batch in the system will appear here.'
                : 'Batches you are assigned to will appear here.'
            }
          />
        </section>
      </main>
    );
  }

  return (
    <main className={PAGE_CLASS}>
      {header}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        {/* ------------------------- recipients ------------------------- */}
        <section className={CARD_CLASS}>
          <h2 className="text-base font-semibold leading-6 text-ink">Who receives it</h2>

          <div className="mt-4 max-w-md">
            <label className={LABEL_CLASS} htmlFor="notify-batch">
              Batch
            </label>
            <Dropdown
              value={batchId}
              options={batches.map((item) => ({
                value: item.id,
                // The unscoped (admin) list can contain archived batches;
                // say so instead of hiding them.
                label: item.isArchived ? `${item.name} (Archived)` : item.name,
              }))}
              onChange={handleBatchChange}
              label="Select a batch"
              size="md"
            />
          </div>

          <fieldset className="mt-5">
            <legend className={LABEL_CLASS}>Audience</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {audienceOptions.map((option) => {
                const isActive = audience === option.value;
                return (
                  <label
                    key={option.value}
                    className={[
                      'flex cursor-pointer flex-col gap-1 rounded-xl border p-4 transition-colors',
                      'focus-within:ring-2 focus-within:ring-brand/25',
                      isActive
                        ? 'border-brand bg-brand/5'
                        : 'border-grey-100 bg-surface hover:border-line',
                    ].join(' ')}
                  >
                    <input
                      type="radio"
                      name="notify-audience"
                      value={option.value}
                      checked={isActive}
                      onChange={() => {
                        setAudience(option.value);
                        setFormError(null);
                      }}
                      className="sr-only"
                    />
                    <span className="text-sm font-semibold leading-5 text-ink">{option.label}</span>
                    <span className="text-xs leading-4 text-ink-500">{option.hint}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* ---------------------- team picker ---------------------- */}
          {audience === 'TEAM' && (
            <div className="mt-5 max-w-md">
              <label className={LABEL_CLASS} htmlFor="notify-team">
                Team
              </label>
              {teamsScope.error ? (
                <p role="alert" className="text-left text-xs text-bad">
                  {teamsScope.error}
                </p>
              ) : teamsScope.loading ? (
                <div className="h-[46px] animate-pulse rounded-xl bg-grey-50" aria-hidden="true" />
              ) : teams.length === 0 ? (
                <p className="text-sm text-ink-500">
                  This batch has no teams yet — notify the entire batch instead.
                </p>
              ) : (
                <Dropdown
                  value={teamId}
                  options={teamOptions}
                  onChange={setTeamId}
                  label="Select a team"
                  size="md"
                />
              )}
            </div>
          )}

          {/* -------------------- individual picker ------------------- */}
          {audience === 'USER' && (
            <div className="mt-5">
              <p className={LABEL_CLASS}>Person</p>
              {internsScope.error ? (
                <p role="alert" className="text-left text-xs text-bad">
                  {internsScope.error}
                </p>
              ) : internsScope.loading ? (
                <div
                  className="h-[46px] max-w-md animate-pulse rounded-xl bg-grey-50"
                  aria-hidden="true"
                />
              ) : interns.length === 0 ? (
                <p className="text-sm text-ink-500">
                  This batch has no members yet — notify another batch instead.
                </p>
              ) : (
                <>
                  <SearchInput
                    value={search}
                    onChange={setSearch}
                    placeholder="Search by name or email…"
                    label="Search people"
                    className="max-w-md"
                  />
                  {filteredInterns.length === 0 ? (
                    <p className="mt-3 text-sm text-ink-500">
                      No one matches &ldquo;{search.trim()}&rdquo;.
                    </p>
                  ) : (
                    <ul className="mt-3 flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
                      {filteredInterns.map((item) => {
                        const isActive = userId === item.id;
                        const teamLabel =
                          item.teams.length > 0
                            ? item.teams.map((entry) => entry.name).join(', ')
                            : 'No team';
                        return (
                          <li key={item.id}>
                            <label
                              className={[
                                'flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-colors',
                                'focus-within:ring-2 focus-within:ring-brand/25',
                                isActive
                                  ? 'border-brand bg-brand/5'
                                  : 'border-grey-100 bg-surface hover:border-line',
                              ].join(' ')}
                            >
                              <input
                                type="radio"
                                name="notify-recipient"
                                value={item.id}
                                checked={isActive}
                                onChange={() => {
                                  setUserId(item.id);
                                  setFormError(null);
                                }}
                                className="sr-only"
                              />
                              <span className="flex min-w-0 flex-col">
                                <span className="truncate text-sm font-semibold leading-5 text-ink">
                                  {item.username}
                                </span>
                                <span className="truncate text-xs leading-4 text-ink-500">
                                  {item.email}
                                </span>
                              </span>
                              <Badge tone={item.teams.length > 0 ? 'neutral' : 'warn'}>
                                {teamLabel}
                              </Badge>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {/* ------------------------- summary ------------------------ */}
          {summary && (
            <p className="mt-5 rounded-lg bg-grey-25 px-4 py-3 text-sm leading-5 text-ink-700">
              {summary}
            </p>
          )}
        </section>

        {/* --------------------------- message -------------------------- */}
        <section className={CARD_CLASS}>
          <h2 className="text-base font-semibold leading-6 text-ink">Message</h2>

          <div className="mt-4 flex flex-col gap-4">
            <div>
              <label className={LABEL_CLASS} htmlFor="notify-title">
                Title
              </label>
              <input
                id="notify-title"
                type="text"
                maxLength={120}
                value={values.title}
                onChange={(event) => setValue('title', event.target.value)}
                placeholder="Standup moved to 10:30"
                className={INPUT_CLASS}
                aria-invalid={Boolean(errors.title)}
              />
              {errors.title && (
                <p role="alert" className="mt-1 text-left text-xs text-bad">
                  {errors.title}
                </p>
              )}
            </div>

            <div>
              <label className={LABEL_CLASS} htmlFor="notify-message">
                Message
              </label>
              <textarea
                id="notify-message"
                rows={5}
                maxLength={5000}
                value={values.message}
                onChange={(event) => setValue('message', event.target.value)}
                placeholder="Write what the recipients need to know…"
                className={`${INPUT_CLASS} min-h-32 resize-y`}
                aria-invalid={Boolean(errors.message)}
              />
              {errors.message && (
                <p role="alert" className="mt-1 text-left text-xs text-bad">
                  {errors.message}
                </p>
              )}
            </div>

            <div>
              <label className={LABEL_CLASS} htmlFor="notify-link">
                Link <span className="font-normal text-ink-400">(optional)</span>
              </label>
              <input
                id="notify-link"
                type="text"
                maxLength={2048}
                value={values.link}
                onChange={(event) => setValue('link', event.target.value)}
                placeholder="/notifications or https://…"
                className={INPUT_CLASS}
                aria-invalid={Boolean(errors.link)}
              />
              {errors.link && (
                <p role="alert" className="mt-1 text-left text-xs text-bad">
                  {errors.link}
                </p>
              )}
            </div>

            {formError && (
              <p role="alert" className="text-left text-xs text-bad">
                {formError}
              </p>
            )}

            <div className="flex justify-end">
              <Button
                type="submit"
                size="md"
                loading={isSending}
                loadingLabel="Sending…"
                startIcon={<Send className="size-5" />}
              >
                Send notification
              </Button>
            </div>
          </div>
        </section>
      </form>
    </main>
  );
}
