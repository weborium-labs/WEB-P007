import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar, Clock, Plus, Users } from 'lucide-react';

import { useToast } from '../../context/ToastContext';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { createBatch, updateBatch } from '../../services/batch.service';
import { getApiErrorMessage } from '../../services/onboarding.service';
import type { CreateBatchPayload, UpdateBatchPayload } from '../../types/batch.types';
import BatchFormModal from '../batch-management/components/BatchFormModal';
import { initials, toCohortBatch, type BatchPhase, type CohortBatch } from './cohort.utils';
import { CohortShell, Notice, PhaseBadge, Tabs } from '../../component/cohort/cohortUI';
import { loadAllBatches, useAsync } from './useCohort';

type Filter = 'all' | BatchPhase;

const FILTERS: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All Batches' },
    { value: 'upcoming', label: 'Upcoming' },
    { value: 'ongoing', label: 'Ongoing' },
    { value: 'ended', label: 'Ended' },
];

function BatchCard({ batch }: { batch: CohortBatch }) {
    const hr = batch.hrs[0];
    return (
        <Link
            to={`/cohort/${batch.id}`}
            className="flex min-h-44 min-w-0 flex-col justify-between gap-4 rounded-[20px] border border-grey-50 bg-surface p-[22px] shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-[#355ce4] dark:focus-visible:outline-[#7fa6ff]"
        >
            <div className="flex items-center justify-between gap-3">
                <h2 className="truncate text-2xl font-bold leading-10 sm:text-[32px]">{batch.name}</h2>
                <PhaseBadge phase={batch.phase} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                    <Calendar className="size-[18px] shrink-0" /> {batch.range}
                </span>
                <span className="flex items-center gap-2">
                    <Clock className="size-[18px]" /> {batch.countdown}
                </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                    <Users className="size-[18px]" /> {batch.memberCount ?? '—'} members
                    {batch.code && <span className="text-ink-500">· {batch.code}</span>}
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#3457e0] to-[#1f2f7a] text-xs font-semibold text-white">
                        {hr ? initials(hr.name) : '—'}
                    </span>
                    <span className="truncate">{hr ? `${hr.name} (HR)` : 'No HR assigned'}</span>
                </span>
            </div>
        </Link>
    );
}

export default function CohortPage() {
    useDocumentTitle('Cohort');
    const { addToast } = useToast();
    const [params, setParams] = useSearchParams();
    const [isFormOpen, setIsFormOpen] = useState(false);
    const { data, error, reload } = useAsync(loadAllBatches);

    const batches = useMemo(() => (data ?? []).map(toCohortBatch), [data]);
    const filter = FILTERS.find((f) => f.value === params.get('status'))?.value ?? 'all';
    const visible = filter === 'all' ? batches : batches.filter((b) => b.phase === filter);

    const handleCreate = async (payload: CreateBatchPayload) => {
        // Errors propagate to the modal, which shows them inline.
        const created = await createBatch(payload);
        addToast(`“${created.name}” is ready to use.`, 'success', undefined, 'Batch created');
        reload();
    };

    const handleUpdate = async (id: string, payload: UpdateBatchPayload) => {
        await updateBatch(id, payload);
        reload();
    };

    return (
        <CohortShell batches={batches}>
            <div className="max-w-[1087px]">
                <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <Tabs
                        options={FILTERS}
                        value={filter}
                        onChange={(value) => setParams(value === 'all' ? {} : { status: value }, { replace: true })}
                    />
                    <button
                        type="button"
                        onClick={() => setIsFormOpen(true)}
                        className="flex h-12 shrink-0 items-center justify-center gap-2.5 rounded-[10px] bg-[#355ce4] px-6 font-semibold text-white hover:bg-[#2a4cc8]"
                    >
                        Create a Batch <Plus className="size-5" />
                    </button>
                </div>

                {error ? (
                    <Notice
                        title="Couldn’t load batches"
                        text={getApiErrorMessage(error, 'Please try again.')}
                        onRetry={reload}
                    />
                ) : !data ? (
                    <div aria-label="Loading batches" className="grid gap-[18px] lg:grid-cols-2 lg:gap-x-[34px]">
                        {Array.from({ length: 4 }, (_, i) => (
                            <div key={i} className="h-44 animate-pulse rounded-[20px] bg-grey-50" />
                        ))}
                    </div>
                ) : visible.length === 0 ? (
                    <Notice
                        title={filter === 'all' ? 'No batches yet' : `No ${filter} batches`}
                        text={filter === 'all' ? 'Create your first batch to get started.' : 'Try another tab.'}
                    />
                ) : (
                    <div className="grid gap-[18px] lg:grid-cols-2 lg:gap-x-[34px]">
                        {visible.map((batch) => (
                            <BatchCard key={batch.id} batch={batch} />
                        ))}
                    </div>
                )}
            </div>

            {isFormOpen && (
                <BatchFormModal
                    key="create"
                    batch={null}
                    onCreate={handleCreate}
                    onUpdate={handleUpdate}
                    onClose={() => setIsFormOpen(false)}
                />
            )}
        </CohortShell>
    );
}