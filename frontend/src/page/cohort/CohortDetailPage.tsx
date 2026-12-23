import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Calendar, Clock, Pencil, Plus, Users } from 'lucide-react';

import { useToast } from '../../context/ToastContext';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { getBatchById, getBatchInterns, updateBatch } from '../../services/batch.service';
import { getApiErrorMessage, getApiErrorStatus } from '../../services/onboarding.service';
import { getTeamsByBatch, type Team } from '../../services/team.service';
import type { UpdateBatchPayload } from '../../types/batch.types';
import BatchFormModal from '../batch-management/components/BatchFormModal';
import { toCohortBatch, toInterns, toPerson } from './cohort.utils';
import { AvatarStack, CohortShell, Notice, PhaseBadge, Tabs } from '../../component/cohort/cohortUI';
import BatchCode from '../../component/cohort/BatchCode';
import TeamFormModal from '../../component/cohort/TeamFormModal';
import { loadAllBatches, useAsync } from './useCohort';

type MemberTab = 'batch' | 'team';

const TABS: { value: MemberTab; label: string }[] = [
    { value: 'batch', label: 'Batch Members' },
    { value: 'team', label: 'Team Members' },
];

export default function CohortDetailPage() {
    const { batchId = '' } = useParams();
    // Keyed so tab, team and modal state never leak between batches.
    return <CohortDetail key={batchId} batchId={batchId} />;
}

function CohortDetail({ batchId }: { batchId: string }) {
    const { addToast } = useToast();
    const [tab, setTab] = useState<MemberTab>('batch');
    const [teamId, setTeamId] = useState('');
    const [editingBatch, setEditingBatch] = useState(false);
    /** `null` = closed, `'new'` = create, otherwise the team being edited. */
    const [teamForm, setTeamForm] = useState<Team | 'new' | null>(null);

    const loader = useCallback(
        async (signal: AbortSignal) => {
            const [batch, interns, teams] = await Promise.all([
                getBatchById(batchId, signal),
                getBatchInterns(batchId, signal),
                getTeamsByBatch(batchId, signal),
            ]);
            return { batch, interns: toInterns(interns), teams };
        },
        [batchId],
    );
    const { data, error, reload } = useAsync(loader);
    const allBatches = useAsync(loadAllBatches);

    const batches = useMemo(() => (allBatches.data ?? []).map(toCohortBatch), [allBatches.data]);
    const batch = data ? toCohortBatch(data.batch) : null;
    useDocumentTitle(batch?.name ?? 'Cohort');

    const teams = data?.teams ?? [];
    const activeTeam = teams.find((t) => t.id === teamId) ?? teams[0];
    const members = tab === 'batch' ? (data?.interns ?? []) : (activeTeam?.interns.map(toPerson) ?? []);

    const handleUpdate = async (id: string, payload: UpdateBatchPayload) => {
        const updated = await updateBatch(id, payload);
        addToast(`“${updated.name}” was updated.`, 'success', undefined, 'Batch updated');
        reload();
        allBatches.reload();
    };

    if (error) {
        const status = getApiErrorStatus(error);
        return (
            <CohortShell batches={batches}>
                <Notice
                    title={status === 404 ? 'Batch not found' : 'Couldn’t load this batch'}
                    text={getApiErrorMessage(error, 'Please try again.')}
                    onRetry={status === 404 ? undefined : reload}
                />
                <Link to="/cohort" className="block text-center text-sm font-semibold underline">
                    Back to all batches
                </Link>
            </CohortShell>
        );
    }

    if (!data || !batch) {
        return (
            <CohortShell batches={batches} activeId={batchId}>
                <div aria-label="Loading batch" className="h-[500px] animate-pulse rounded-[20px] bg-grey-50" />
            </CohortShell>
        );
    }

    const locked = batch.isArchived;

    return (
        <CohortShell batches={batches} activeId={batchId}>
            <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_464px] xl:gap-[50px]">
                <section className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <h2 className="text-[28px] font-bold leading-10 sm:text-[32px]">{batch.name}</h2>
                        <PhaseBadge phase={batch.phase} />
                        <button
                            type="button"
                            disabled={locked}
                            onClick={() => setEditingBatch(true)}
                            className="flex h-10 items-center gap-2.5 rounded-[10px] bg-grey-50 px-6 text-sm font-semibold disabled:opacity-50"
                        >
                            <Pencil className="size-4" /> Edit Details
                        </button>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-7 gap-y-2 text-sm sm:pl-3">
                        <span className="flex items-center gap-2">
                            <Calendar className="size-[18px] shrink-0" /> {batch.range}
                        </span>
                        <span className="flex items-center gap-2">
                            <Clock className="size-[18px]" /> {batch.countdown}
                        </span>
                        <span className="flex items-center gap-2">
                            <Users className="size-[18px]" /> {data.interns.length} members
                        </span>
                        {batch.code && <BatchCode code={batch.code} />}
                        <AvatarStack people={batch.hrs} label="HRs" />
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                        <Tabs options={TABS} value={tab} onChange={setTab} />
                        {tab === 'team' && activeTeam && (
                            <select
                                aria-label="Select team"
                                value={activeTeam.id}
                                onChange={(e) => setTeamId(e.target.value)}
                                className="h-12 max-w-full rounded-xl bg-surface px-4 text-base font-medium"
                            >
                                {teams.map((team) => (
                                    <option key={team.id} value={team.id}>
                                        {team.name}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    {members.length === 0 ? (
                        <Notice title={tab === 'team' && !activeTeam ? 'No teams yet' : 'No members yet'} />
                    ) : (
                        <ul className="mt-6 grid grid-cols-1 gap-x-2 gap-y-6 pl-3 min-[420px]:grid-cols-2 md:grid-cols-3 2xl:grid-cols-4">
                            {members.map((member, index) => (
                                <li key={member.id} className="flex min-w-0 items-center gap-2">
                                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#b4ccf0] to-[#6f8fc4] text-xs font-semibold text-white">
                                        B{index + 1}
                                    </span>
                                    <span title={member.name} className="truncate text-sm font-semibold">
                                        {member.name}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <aside className="min-w-0 rounded-[20px] bg-surface p-[22px] shadow-sm">
                    <div className="mb-5 flex items-center justify-between gap-3">
                        <h2 className="text-[28px] font-bold">Teams</h2>
                        <button
                            type="button"
                            disabled={locked}
                            onClick={() => setTeamForm('new')}
                            className="flex h-12 items-center gap-2.5 rounded-[10px] bg-grey-50 px-6 text-sm font-semibold disabled:opacity-50"
                        >
                            Create a Team <Plus className="size-5" />
                        </button>
                    </div>
                    {teams.length === 0 ? (
                        <Notice title="No teams yet" text="Create the first team for this batch." />
                    ) : (
                        <ul className="flex flex-col gap-4">
                            {teams.map((team) => {
                                const managers = [...team.groupManagers];
                                if (team.gpm && !managers.some((m) => m.id === team.gpm?.id)) managers.unshift(team.gpm);
                                return (
                                    <li key={team.id}>
                                        <div className="flex items-center justify-between gap-3">
                                            <button
                                                type="button"
                                                title={team.name}
                                                onClick={() => {
                                                    setTeamId(team.id);
                                                    setTab('team');
                                                }}
                                                className="min-w-0 truncate text-left text-2xl font-bold sm:text-[32px] sm:leading-10"
                                            >
                                                {team.name}
                                            </button>
                                            <button
                                                type="button"
                                                aria-label={`Edit ${team.name}`}
                                                disabled={locked}
                                                onClick={() => setTeamForm(team)}
                                                className="flex h-10 w-16 shrink-0 items-center justify-center rounded-[10px] bg-grey-50 disabled:opacity-50"
                                            >
                                                <Pencil className="size-4" />
                                            </button>
                                        </div>
                                        <div className="mt-2 flex items-center justify-between gap-3">
                                            <span className="flex items-center gap-2 text-sm">
                                                <Users className="size-[18px]" /> {team._count.interns} members
                                            </span>
                                            <AvatarStack people={managers.map(toPerson)} label="managers" />
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </aside>
            </div>

            {editingBatch && (
                <BatchFormModal
                    key={data.batch.id}
                    batch={data.batch}
                    onCreate={async () => { }}
                    onUpdate={handleUpdate}
                    onClose={() => setEditingBatch(false)}
                />
            )}
            {teamForm && (
                
                <TeamFormModal
                    batchId={batchId}
                    team={teamForm === 'new' ? null : teamForm}
                    interns={data.interns}
                    onClose={() => setTeamForm(null)}
                    onChanged={reload}
                />
            )}
        </CohortShell>
    );
}