import type { BatchInternsResponse, BatchStaffView } from '../../types/batch.types';

export type BatchPhase = 'upcoming' | 'ongoing' | 'ended';

export interface Person {
    id: string;
    name: string;
    active: boolean;
}

export interface CohortBatch {
    id: string;
    name: string;
    code: string | null;
    phase: BatchPhase;
    range: string;
    countdown: string;
    memberCount: number | null;
    hrs: Person[];
    isArchived: boolean;
}

type Loose = Record<string, unknown>;

const asObject = (value: unknown): Loose => (value && typeof value === 'object' ? (value as Loose) : {});

export const toPerson = (raw: unknown): Person => {
    const outer = asObject(raw);
    // Some APIs nest the account: { user: {...} } or { hr: {...} }.
    const u = asObject(outer.user ?? outer.hr ?? outer);
    return {
        id: String(u.id ?? outer.userId ?? ''),
        name: String(u.username ?? u.name ?? u.fullName ?? u.email ?? 'Unnamed'),
        active: u.activeStatus !== false,
    };
};

const firstArray = (source: Loose, keys: string[]): unknown[] => {
    for (const key of keys) {
        const value = source[key];
        if (Array.isArray(value)) return value;
    }
    return [];
};

export const toInterns = (response: BatchInternsResponse): Person[] => {
    const raw: unknown = response;
    const list = Array.isArray(raw) ? raw : firstArray(asObject(raw), ['interns', 'items', 'users']);
    return list.map(toPerson).filter((p) => p.id);
};

const DAY = 86_400_000;

/** Calendar day in UTC, so a date-only value never shifts by timezone. */
const dayOf = (value: unknown): number | null => {
    const date = new Date(value as string);
    if (!value || Number.isNaN(date.getTime())) return null;
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

const formatDay = (day: number) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(day);

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * THE ONLY PLACE that assumes `BatchStaffView` field names.
 * If HR names or member counts show as "—", fix the keys here.
 */
export const toCohortBatch = (batch: BatchStaffView): CohortBatch => {
    const b = batch as unknown as Loose;
    const start = dayOf(b.startDate);
    const end = dayOf(b.endDate);
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

    let phase: BatchPhase = 'ongoing';
    let countdown = '—';
    if (start !== null && today < start) {
        phase = 'upcoming';
        countdown = `${days((start - today) / DAY)} to go`;
    } else if (end !== null && today > end) {
        phase = 'ended';
        countdown = `Ended ${days((today - end) / DAY)} ago`;
    } else if (end !== null) {
        countdown = end === today ? 'Ends today' : `${days((end - today) / DAY)} remaining`;
    }

    let range = 'Dates not set';
    if (start !== null && end !== null) {
        const months = Math.round((end - start) / (DAY * 30.44));
        const length = months >= 1 ? `${months} ${months === 1 ? 'month' : 'months'}` : days((end - start) / DAY);
        range = `${formatDay(start)} - ${formatDay(end)} (${length})`;
    }

    const counts = asObject(b._count ?? b.counts);
    const count = [b.memberCount, b.internCount, counts.interns, counts.members, counts.users].find(
        (v): v is number => typeof v === 'number',
    );

    return {
        id: String(b.id),
        name: String(b.name),
        code: typeof b.code === 'string' && b.code ? b.code : null,
        phase,
        range,
        countdown,
        memberCount: count ?? null,
        hrs: firstArray(b, ['hrs', 'hr', 'hrUsers', 'owners', 'hrOwners']).map(toPerson),
        isArchived: b.isArchived === true,
    };
};

export const initials = (name: string) =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]!.toUpperCase())
        .join('') || '?';