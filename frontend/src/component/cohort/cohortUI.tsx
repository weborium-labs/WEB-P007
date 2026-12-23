import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, School, UsersRound } from 'lucide-react';

import { useAuthStore } from '../../store/auth.store';
import { initials, type BatchPhase, type CohortBatch, type Person } from '../../page/cohort/cohort.utils';

const ORG_NAME = 'IISPPR';
const COLORS = ['bg-[#3457e0]', 'bg-[#3b1fd1]', 'bg-[#c236c2]', 'bg-[#3f8f34]'];

export function CohortShell({
    batches,
    activeId,
    children,
}: {
    batches: CohortBatch[];
    activeId?: string;
    children: ReactNode;
}) {
    const navigate = useNavigate();
    const role = useAuthStore((s) => s.user?.role) ?? '';

    return (
        <main className="min-h-screen min-w-0 bg-grey-25 px-4 pb-10 pt-6 font-inter text-ink sm:pl-[45px] sm:pr-[39px] sm:pt-[34px]">
            <header className="mb-6 flex flex-wrap items-center justify-between gap-3 sm:mb-[27px]">
                <h1 className="text-[28px] font-bold leading-[48px] tracking-tight sm:text-[40px]">Cohort</h1>
                <div className="flex items-center gap-3 sm:gap-7">
                    <div className="hidden h-12 items-center gap-6 rounded-full bg-surface px-4 text-sm font-medium shadow-sm md:flex">
                        <span className="flex items-center gap-2">
                            <School className="size-[22px]" /> {ORG_NAME}
                        </span>
                        <label className="flex items-center gap-2">
                            <UsersRound className="size-[22px]" />
                            <select
                                aria-label="Switch batch"
                                value={activeId ?? ''}
                                onChange={(e) => navigate(e.target.value ? `/cohort/${e.target.value}` : '/cohort')}
                                className="max-w-40 appearance-none truncate bg-transparent pr-1 outline-none"
                            >
                                <option value="">All batches</option>
                                {batches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className="size-4 text-ink-500" />
                        </label>
                    </div>
                    <Link to="/notifications" aria-label="Notifications">
                        <Bell className="size-6" />
                    </Link>
                    <Link
                        to="/profile"
                        aria-label="Profile"
                        className="flex size-8 items-center justify-center rounded-full bg-gradient-to-b from-[#3457e0] to-[#1f2f7a] text-xs font-semibold text-white"
                    >
                        {role.slice(0, 2)}
                    </Link>
                </div>
            </header>
            {children}
        </main>
    );
}

const PHASE = {
    ongoing: { label: 'Running', className: 'text-[#4caf5f]' },
    upcoming: { label: 'Upcoming', className: 'text-[#e08a12]' },
    ended: { label: 'Ended', className: 'text-[#959aab]' },
} satisfies Record<BatchPhase, { label: string; className: string }>;

export function PhaseBadge({ phase }: { phase: BatchPhase }) {
    return (
        <span className={`flex shrink-0 items-center gap-[11px] text-sm font-medium ${PHASE[phase].className}`}>
            <span className="size-1.5 rounded-full bg-current" />
            {PHASE[phase].label}
        </span>
    );
}

export function Tabs<T extends string>({
    options,
    value,
    onChange,
}: {
    options: { value: T; label: string }[];
    value: T;
    onChange: (value: T) => void;
}) {
    return (
        <div role="tablist" className="flex h-12 max-w-full gap-2 overflow-x-auto rounded-xl bg-grey-50 p-1">
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    role="tab"
                    aria-selected={option.value === value}
                    onClick={() => onChange(option.value)}
                    className={`shrink-0 rounded-[10px] px-3 text-sm font-medium sm:px-[21px] sm:text-base ${option.value === value ? 'bg-surface shadow-sm' : ''
                        }`}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

export function AvatarStack({ people, label }: { people: Person[]; label: string }) {
    const [open, setOpen] = useState(false);
    if (people.length === 0) return <span className="text-sm text-ink-500">No {label}</span>;

    return (
        <div className="relative">
            <button
                type="button"
                aria-expanded={open}
                aria-label={`Show ${label}`}
                onClick={() => setOpen((o) => !o)}
                onBlur={() => setOpen(false)}
                className="flex h-11 items-center gap-2 rounded-xl bg-surface px-3"
            >
                <span className="flex">
                    {people.slice(0, 4).map((person, i) => (
                        <span
                            key={person.id || i}
                            className={`-ml-4 flex size-8 items-center justify-center rounded-full text-xs font-semibold text-white first:ml-0 ${COLORS[i % COLORS.length]}`}
                        >
                            {initials(person.name)}
                        </span>
                    ))}
                </span>
                <ChevronDown className="size-4" />
            </button>
            {open && (
                <ul className="absolute right-0 z-20 mt-1 w-52 rounded-xl border border-grey-50 bg-surface p-2 text-sm shadow-lg">
                    {people.map((person, i) => (
                        <li key={person.id || i} className="truncate px-2 py-1.5">
                            {person.name}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export function Notice({ title, text, onRetry }: { title: string; text?: string; onRetry?: () => void }) {
    return (
        <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <p className="font-semibold">{title}</p>
            {text && <p className="max-w-sm text-sm text-ink-500">{text}</p>}
            {onRetry && (
                <button type="button" onClick={onRetry} className="rounded-lg bg-grey-50 px-4 py-2 text-sm font-semibold">
                    Try again
                </button>
            )}
        </div>
    );
}