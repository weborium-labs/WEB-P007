import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import Badge from '../../component/ui/Badge';
import Button from '../../component/Button';
import EmptyState from '../../component/ui/EmptyState';
import PageHeader from '../../component/ui/PageHeader';
import StatCard from '../../component/ui/StatCard';
import StatTile from '../../component/ui/StatTile';
import { ArrowLeftIcon } from '../../component/ui/icons';
import BatchFormModal from './components/BatchFormModal';
import HrOwnersModal from './components/HrOwnersModal';
import { BATCH_STATUS_LABELS, BATCH_STATUS_TONES, formatBatchDay } from '../../data/batch.data';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { formatDateTime } from '../../lib/format';
import { getBatchById, getBatchInterns, getBatchTeams, setBatchHr, updateBatch } from '../../services/batch.service';
import { getApiErrorStatus } from '../../services/onboarding.service';
import type { AssignHrPayload, BatchIntern, BatchStaffView, BatchTeam, UpdateBatchPayload } from '../../types/batch.types';
import { useToast } from '../../context/ToastContext';
import { useAuthStore } from '../../store/auth.store';
import type { ApiClientError } from '../../api/apiClient';
import { Check, Copy } from 'lucide-react';

/**
 * Batch details (deep-linkable at `/batches/:batchId`).
 *
 * Shows only relationships the backend actually exposes for a batch: the
 * staff view (schedule, code, HR owners, member counts), the teams from
 * `GET /teams?batchId=` and every intern of the batch — placed in a team or
 * not — from `GET /batch/:batchId/interns`. Admins can open a full user
 * record from the intern cards (`/admin/users/:userId` is ADMIN-only).
 *
 * The back control returns to the directory when there is history and falls
 * back to it on a direct landing, so the list's search and page state is
 * never lost (same rule as `UserDetailPage`).
 */
export default function BatchDetailsPage() {
  useDocumentTitle('Batch details');
  const { batchId = '' } = useParams<{ batchId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { addToast } = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');

  const [batch, setBatch] = useState<BatchStaffView | null>(null);
  const [teams, setTeams] = useState<BatchTeam[]>([]);
  const [interns, setInterns] = useState<BatchIntern[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiClientError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!batchId) return;
    const controller = new AbortController();

    const load = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const [batchRow, teamsPage, internsPage] = await Promise.all([
          getBatchById(batchId, controller.signal),
          getBatchTeams(batchId, controller.signal),
          getBatchInterns(batchId, controller.signal),
        ]);
        setBatch(batchRow);
        setTeams(teamsPage.teams);
        setInterns(internsPage.interns);
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoadError(error as ApiClientError);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [batchId, reloadKey]);

  const handleBack = () => {
    if (location.key === 'default') {
      navigate('/batches');
    } else {
      navigate(-1);
    }
  };

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isHrOpen, setIsHrOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async (batchCode: string) => {
    try {
      await navigator.clipboard.writeText(batchCode);
      setCopied(true);

      // Reset the "Copied!" message after 2 seconds
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  };

  const handleUpdate = async (targetId: string, payload: UpdateBatchPayload) => {
    const updated = await updateBatch(targetId, payload);
    addToast(`“${updated.name}” was updated.`, 'success', undefined, 'Batch updated');
    // Header, schedule and teams all depend on the write — reload them.
    setReloadKey((key) => key + 1);
  };

  const handleSetHr = async (targetId: string, payload: AssignHrPayload) => {
    await setBatchHr(targetId, payload);
    addToast('HR owners were updated.', 'success', undefined, 'HR owners saved');
    // The owner list appears in the header tile and the details table.
    setReloadKey((key) => key + 1);
  };

  const notFound = getApiErrorStatus(loadError) === 404;

  // Every intern of the batch from `GET /batch/:batchId/interns` — including
  // interns who have not been placed in a team yet (they never reach the
  // teams payload, which is why the details view has its own source).
  const internRows = interns.map((intern) => ({
    ...intern,
    teamLabel:
      intern.teams.length > 0 ? intern.teams.map((team) => team.name).join(', ') : 'No team yet',
  }));
  const unplacedInterns = internRows.filter((row) => row.teams.length === 0).length;

  return (
    <main className="@container flex min-h-screen flex-col gap-6 bg-grey-25 pb-8 pl-4 pr-4 pt-6 font-inter sm:pl-10 sm:pr-[34px] sm:pt-8">
      <PageHeader
        title={batch ? batch.name : 'Batch details'}
        subtitle={batch ? `${batch.batchCode} · Created ${formatDateTime(batch.createdAt)}` : undefined}
        actions={
          <>
            {batch && !batch.isArchived && (
              <Button size="md" onClick={() => setIsFormOpen(true)}>
                Edit batch
              </Button>
            )}
            <Button variant="outline" size="md" startIcon={<ArrowLeftIcon className="size-5" />} onClick={handleBack}>
              Back to batches
            </Button>
          </>
        }
      />

      {isLoading && !batch ? (
        <div aria-hidden="true" className="flex flex-col gap-4">
          <div className="h-28 animate-pulse rounded-2xl bg-grey-50" />
          <div className="h-48 animate-pulse rounded-2xl bg-grey-50" />
          <div className="h-56 animate-pulse rounded-2xl bg-grey-50" />
        </div>
      ) : loadError || !batch ? (
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-grey-50 bg-surface px-6 py-14 text-center shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)]">
          <p className="text-base font-semibold leading-6 text-ink">
            {notFound ? 'Batch not found' : 'Couldn’t load this batch'}
          </p>
          <p className="max-w-sm text-sm leading-5 text-ink-500">
            {notFound
              ? 'It may have been deleted, or you may not have access to it.'
              : loadError?.message ?? 'Something went wrong while loading the batch.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="outline" size="sm" onClick={handleBack}>
              Back to batches
            </Button>
            {!notFound && (
              <Button variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
                Try again
              </Button>
            )}
          </div>
        </section>
      ) : (
        <>
          <StatCard
            title="Membership"
            subtitle="Who belongs to this batch."
            columns="3"
            action={
              batch && !batch.isArchived ? (
                <Button variant="outline" size="sm" onClick={() => setIsHrOpen(true)}>
                  Manage HR
                </Button>
              ) : undefined
            }
          >
            <StatTile
              label="Interns"
              value={batch.counts.interns}
              hint={batch.counts.interns === 1 ? 'member assigned' : 'members assigned'}
            />
            <StatTile
              label="Teams"
              value={batch.counts.teams}
              hint={batch.counts.teams === 1 ? 'team in this batch' : 'teams in this batch'}
            />
            <StatTile
              label="HR owners"
              value={batch.hr.length}
              hint={batch.hr.length > 0 ? batch.hr.map((owner) => owner.username).join(', ') : 'No owner yet'}
            />
          </StatCard>

          <section className="rounded-2xl border border-grey-50 bg-surface p-5 shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)] sm:p-6">
            <h2 className="text-lg font-semibold leading-7 text-ink">Batch details</h2>

            <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="min-w-0">
                <dt className="text-sm leading-5 text-ink-500">Status</dt>
                <dd className="mt-1 flex flex-wrap items-center gap-1.5">
                  <Badge tone={BATCH_STATUS_TONES[batch.status]} dot>
                    {BATCH_STATUS_LABELS[batch.status]}
                  </Badge>
                  {batch.isArchived && (
                    <Badge tone="bad" dot>
                      Archived
                    </Badge>
                  )}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-sm leading-5 text-ink-500">Schedule</dt>
                <dd className="mt-1 text-sm leading-5 text-ink">
                  {formatBatchDay(batch.startDay)} – {formatBatchDay(batch.endDay)}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-sm leading-5 text-ink-500">Batch code</dt>
                <div className='flex gap-2 items-center'>
                  <dd className="mt-1 truncate font-mono text-sm leading-5 text-ink">{batch.batchCode}</dd>
                  <button onClick={() => { handleCopy(batch.batchCode) }} className="mt-1 truncate font-mono text-sm leading-5 text-ink hover:cursor-pointer">
                    {copied ? (<div className='flex gap-1 items-center'>copied <Check size={16} /></div>) : <Copy size={16} />}
                  </button>
                </div>
              </div>

              <div className="min-w-0">
                <dt className="text-sm leading-5 text-ink-500">Created</dt>
                <dd className="mt-1 text-sm leading-5 text-ink">{formatDateTime(batch.createdAt)}</dd>
              </div>

              <div className="min-w-0">
                <dt className="text-sm leading-5 text-ink-500">Last updated</dt>
                <dd className="mt-1 text-sm leading-5 text-ink">{formatDateTime(batch.updatedAt)}</dd>
              </div>

              <div className="min-w-0">
                <dt className="text-sm leading-5 text-ink-500">HR owners</dt>
                <dd className="mt-1 truncate text-sm leading-5 text-ink">
                  {batch.hr.length > 0 ? batch.hr.map((owner) => owner.username).join(', ') : '—'}
                </dd>
              </div>
            </dl>
          </section>

          <StatCard
            title="Interns"
            subtitle={
              unplacedInterns > 0
                ? `${internRows.length} in this batch — ${unplacedInterns} not yet assigned to a team.`
                : `${internRows.length} intern${internRows.length === 1 ? '' : 's'} in this batch.`
            }
            columns="3"
          >
            {internRows.length === 0 ? (
              <div className="col-span-full">
                <EmptyState title="No interns yet" description="Interns added to this batch will appear here." />
              </div>
            ) : (
              internRows.map((intern) => {
                const card = (
                  <>
                    <p className="truncate text-sm font-semibold leading-5 text-ink">{intern.username}</p>
                    <p className="truncate text-xs leading-4 text-ink-500" title={intern.email}>
                      {intern.email}
                    </p>
                    <p className="truncate text-xs leading-4 text-ink-400">{intern.teamLabel}</p>
                  </>
                );

                // Admins can open the full user record; that route is
                // ADMIN-only, so HR sees the plain card.
                return isAdmin ? (
                  <Link
                    key={intern.id}
                    to={`/admin/users/${intern.id}`}
                    aria-label={`View details of ${intern.username}`}
                    className="flex min-w-0 flex-col gap-1 rounded-2xl border border-grey-50 bg-surface px-4 py-3.5 shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)] transition-colors hover:bg-grey-25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
                  >
                    {card}
                  </Link>
                ) : (
                  <div
                    key={intern.id}
                    className="flex min-w-0 flex-col gap-1 rounded-2xl border border-grey-50 bg-surface px-4 py-3.5 shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)]"
                  >
                    {card}
                  </div>
                );
              })
            )}
          </StatCard>

          <StatCard
            title="Teams"
            subtitle={`${teams.length} of ${batch.counts.teams} team${batch.counts.teams === 1 ? '' : 's'} listed for this batch.`}
            columns="3"
          >
            {teams.length === 0 ? (
              <div className="col-span-full">
                <EmptyState title="No teams yet" description="Teams created for this batch will appear here." />
              </div>
            ) : (
              teams.map((team) => {
                const internNames = team.interns.map((intern) => intern.username).join(', ');
                const managerNames = team.groupManagers.map((manager) => manager.username).join(', ');

                return (
                  <div
                    key={team.id}
                    className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-grey-50 bg-surface px-4 py-3.5 shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)]"
                  >
                    <p className="truncate text-sm font-semibold leading-5 text-ink">{team.name}</p>
                    <p className="truncate text-xs leading-4 text-ink-500">
                      {team._count.interns} intern{team._count.interns === 1 ? '' : 's'}
                      {team.gpm ? ` · GPM ${team.gpm.username}` : ' · No GPM yet'}
                    </p>
                    {managerNames && (
                      <p className="truncate text-xs leading-4 text-ink-500" title={managerNames}>
                        Managers: {managerNames}
                      </p>
                    )}
                    <p className="truncate text-xs leading-4 text-ink-400" title={internNames}>
                      {internNames || 'No interns assigned'}
                    </p>
                  </div>
                );
              })
            )}
          </StatCard>
        </>
      )}

      {isFormOpen && batch && (
        <BatchFormModal batch={batch} onUpdate={handleUpdate} onClose={() => setIsFormOpen(false)} />
      )}

      {isHrOpen && batch && (
        <HrOwnersModal batch={batch} onAssign={handleSetHr} onClose={() => setIsHrOpen(false)} />
      )}
    </main>
  );
}
