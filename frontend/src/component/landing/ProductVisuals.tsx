import type { ReactNode } from "react";

import Avatar from "../intern-dashboard/Avatar";
import ChatsPanel from "../intern-dashboard/ChatsPanel";
import OverviewStats from "../intern-dashboard/OverviewStats";
import Salutation from "../intern-dashboard/Salutation";
import TasksSection from "../intern-dashboard/TaskSection";
import Badge from "../ui/Badge";
import StatCard from "../ui/StatCard";
import StatTile from "../ui/StatTile";
import {
    CHATS,
    INTERN_NAME,
    ONBOARDING_DOCUMENTS,
    OVERVIEW_STATS,
    TASKS,
} from "../../data/intern-dashboard.data";
import {
    ATTENDANCE_STATUS_LABELS,
    LEAVE_STATUS_LABELS,
    ROLE_LABELS,
    ROLE_TONES,
    TICKET_STATUS_LABELS,
    VERIFICATION_LABELS,
    VERIFICATION_TONES,
} from "../../data/admin.data";
import type { AttendanceStatus, LeaveStatus, TicketStatus, UserRole, VerificationStatus } from "../../lib/admin.schemas";

/* ==========================================================================
   IMS landing — product visuals.

   Every screen below reuses the real presentational components and real
   placeholder data from the app, so the landing never shows invented
   functionality. Screens are decorative (`inert`) and wrapped in
   `.ims-light-scope`, which re-declares the light `--c-*` palette so the
   mocks render light even when the site is in dark mode.
   ========================================================================== */

interface ScreenProps {
    label: string;
    children: ReactNode;
}

function Screen({ label, children }: ScreenProps) {
    return (
        <div className="ims-product" role="img" aria-label={label} inert>
            <div className="ims-light-scope ims-mock">{children}</div>
        </div>
    );
}

/* Sample admin figures — labelled as sample data where they appear. */
const ADMIN_OVERVIEW = [
    { id: "users", label: "Total users", value: "148", suffix: "" },
    { id: "active", label: "Active accounts", value: "139", suffix: "" },
    { id: "pending", label: "Pending verification", value: "12", suffix: "" },
    { id: "recent", label: "New this month", value: "21", suffix: "" },
] as const;

const ROLE_SPLIT: ReadonlyArray<{ role: UserRole; count: number }> = [
    { role: "INTERN", count: 120 },
    { role: "GPM", count: 14 },
    { role: "HR", count: 10 },
    { role: "ADMIN", count: 4 },
];

const RECENT_USERS: ReadonlyArray<{
    name: string;
    email: string;
    role: UserRole;
    verification: VerificationStatus;
}> = [
    { name: "Aarav Mehta", email: "aarav@iisppr.org", role: "INTERN", verification: "APPROVED" },
    { name: "Neha Kapoor", email: "neha@iisppr.org", role: "HR", verification: "APPROVED" },
    { name: "Tejas Thakkar", email: "tejas@iisppr.org", role: "GPM", verification: "APPROVED" },
    { name: "Ishita Rao", email: "ishita@iisppr.org", role: "INTERN", verification: "PENDING" },
    { name: "Kabir Shah", email: "kabir@iisppr.org", role: "INTERN", verification: "NOT_SUBMITTED" },
];

const initialsOf = (name: string): string => name.slice(0, 2).toUpperCase();

/* ==========================================================================
   Intern dashboard — hero visual
   ========================================================================== */

export function InternDashboardScreen() {
    return (
        <Screen label="IMS intern dashboard with score, tasks and chats">
            <div className="ims-mock__top">
                <Salutation name={INTERN_NAME} />
                <div className="ims-caption" style={{ color: "#647087" }}>
                    IISPPR · B-Jan7:Jul7
                </div>
            </div>

            <OverviewStats stats={OVERVIEW_STATS} />

            <div className="ims-mock__grid ims-mock__grid--split">
                <TasksSection tasks={TASKS.slice(0, 3)} />
                <ChatsPanel chats={CHATS} />
            </div>
        </Screen>
    );
}

/* ==========================================================================
   Admin dashboard — showcase 1
   ========================================================================== */

export function AdminDashboardScreen() {
    const total = ROLE_SPLIT.reduce((sum, entry) => sum + entry.count, 0);

    return (
        <Screen label="IMS admin dashboard with platform overview statistics">
            <div className="ims-mock__top">
                <div>
                    <p style={{ fontSize: 28, fontWeight: 600, lineHeight: 1.1, letterSpacing: "-0.374px", color: "#101828" }}>
                        Admin Dashboard
                    </p>
                    <p className="ims-mock__panel-sub" style={{ marginTop: 6 }}>
                        Everything happening across the platform, at a glance.
                    </p>
                </div>
                <span className="ims-mock__link">Manage users</span>
            </div>

            <OverviewStats stats={ADMIN_OVERVIEW} />

            <div className="ims-mock__grid ims-mock__grid--admin">
                <StatCard title="Roles" subtitle="How access is distributed across the platform" columns="1">
                    {ROLE_SPLIT.map((entry) => {
                        const percent = Math.round((entry.count / total) * 100);
                        return (
                            <div key={entry.role} className="flex flex-col gap-1.5">
                                <div className="flex items-center justify-between gap-3">
                                    <Badge tone={ROLE_TONES[entry.role]}>{ROLE_LABELS[entry.role]}</Badge>
                                    <span className="text-sm leading-5 text-ink-500">
                                        <span className="font-medium text-ink">{entry.count}</span> ({percent}%)
                                    </span>
                                </div>
                                <div className="ims-mock__bar" role="img" aria-label={`${ROLE_LABELS[entry.role]}: ${entry.count} users`}>
                                    <span
                                        style={{
                                            width: `${percent}%`,
                                            background:
                                                ROLE_TONES[entry.role] === "brand"
                                                    ? "var(--c-brand)"
                                                    : ROLE_TONES[entry.role] === "ok"
                                                        ? "var(--c-ok)"
                                                        : ROLE_TONES[entry.role] === "warn"
                                                            ? "var(--c-warn)"
                                                            : "var(--c-line-mid)",
                                        }}
                                    />
                                </div>
                            </div>
                        );
                    })}
                </StatCard>

                <StatCard title="Recent signups" subtitle="The five newest accounts">
                    <ul className="col-span-full flex flex-col">
                        {RECENT_USERS.map((user) => (
                            <li key={user.email} className="ims-mock__row">
                                <Avatar
                                    initials={initialsOf(user.name)}
                                    gradient={user.role === "INTERN" ? "blue" : "purple"}
                                />
                                <span className="ims-mock__row-id">
                                    <span className="ims-mock__row-name block truncate">{user.name}</span>
                                    <span className="ims-mock__row-meta block truncate">{user.email}</span>
                                </span>
                                <Badge tone={ROLE_TONES[user.role]}>{ROLE_LABELS[user.role]}</Badge>
                                <span className="ims-mock__row-meta hidden sm:inline">
                                    {VERIFICATION_LABELS[user.verification]}
                                </span>
                            </li>
                        ))}
                    </ul>
                </StatCard>
            </div>
        </Screen>
    );
}

/* ==========================================================================
   Task management — showcase 2
   ========================================================================== */

export function TasksScreen() {
    return (
        <Screen label="IMS task list with assignees, teams and dates">
            <div className="ims-mock__panel">
                <div className="ims-mock__panel-head">
                    <div>
                        <h3>Tasks Assigned</h3>
                        <p className="ims-mock__panel-sub">Your current workload and upcoming deadlines.</p>
                    </div>
                    <span className="ims-mock__link">View all</span>
                </div>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,326px),326px))] gap-6">
                    {TASKS.map((task) => (
                        <li key={task.id} className="max-w-[326px]">
                            <article className="flex h-[152px] flex-col overflow-hidden rounded-2xl border border-grey-50 bg-surface px-3 pb-3.5 pt-3">
                                <h3 className="line-clamp-2 pr-1 text-xl font-semibold leading-7 text-ink">{task.title}</h3>
                                <div className="mx-[3px] mt-auto flex flex-col items-center gap-3 text-xs leading-4 text-ink">
                                    <div className="flex w-full items-center justify-between gap-2">
                                        <span className="flex min-w-0 items-center gap-1">
                                            <Avatar initials={task.assignee.initials} gradient="purple" size="xs" />
                                            <span className="truncate">{task.assignee.name}</span>
                                        </span>
                                        <span className="shrink-0">{task.team}</span>
                                    </div>
                                    <div className="flex items-center gap-3 whitespace-nowrap">
                                        <span>{task.start}</span>
                                        <span aria-hidden="true">→</span>
                                        <span>{task.end}</span>
                                    </div>
                                </div>
                            </article>
                        </li>
                    ))}
                </ul>
            </div>
        </Screen>
    );
}

/* ==========================================================================
   Attendance & leaves — showcase 3
   ========================================================================== */

const ATTENDANCE_TODAY: ReadonlyArray<{ status: AttendanceStatus; value: string; hint?: string }> = [
    { status: "PRESENT", value: "23", hint: "92% present rate" },
    { status: "ABSENT", value: "1" },
    { status: "HALF_DAY", value: "0" },
    { status: "LEAVE", value: "1" },
];

const LEAVES: ReadonlyArray<{ status: LeaveStatus; value: string }> = [
    { status: "APPROVED", value: "4" },
    { status: "SCRUTINY", value: "2" },
    { status: "REJECT", value: "1" },
];

const ATTENDANCE_TONE: Record<AttendanceStatus, "ok" | "bad" | "warn" | "default"> = {
    PRESENT: "ok",
    ABSENT: "bad",
    HALF_DAY: "warn",
    LEAVE: "default",
};

export function AttendanceScreen() {
    return (
        <Screen label="IMS attendance summary with present, absent and leave counts">
            <div className="ims-mock__grid">
                <StatCard
                    title="Attendance"
                    subtitle="Today · Batch B-Jan7:Jul7"
                    columns="4"
                    action={<span className="ims-mock__link">25 interns</span>}
                >
                    {ATTENDANCE_TODAY.map((entry) => (
                        <StatTile
                            key={entry.status}
                            label={ATTENDANCE_STATUS_LABELS[entry.status]}
                            value={entry.value}
                            hint={entry.hint}
                            tone={ATTENDANCE_TONE[entry.status]}
                        />
                    ))}
                </StatCard>

                <StatCard title="Leaves" subtitle="This month" columns="3">
                    {LEAVES.map((entry) => (
                        <StatTile
                            key={entry.status}
                            label={LEAVE_STATUS_LABELS[entry.status]}
                            value={entry.value}
                            tone={entry.status === "APPROVED" ? "ok" : entry.status === "REJECT" ? "bad" : "warn"}
                        />
                    ))}
                </StatCard>
            </div>
        </Screen>
    );
}

/* ==========================================================================
   Teams & batches — showcase 4
   ========================================================================== */

const TEAMS: ReadonlyArray<{ name: string; interns: number; batch: string; manager: string }> = [
    { name: "#Team-Name", interns: 7, batch: "B-Jan7:Jul7", manager: "Tejas Thakkar" },
    { name: "#Design-Team", interns: 6, batch: "B-Jan7:Jul7", manager: "Maya Lin" },
    { name: "#Dev-Team", interns: 8, batch: "B-Apr7:Oct7", manager: "Aisha Khan" },
];

export function TeamsScreen() {
    return (
        <Screen label="IMS batches and teams with group managers">
            <div className="ims-mock__top">
                <div>
                    <p style={{ fontSize: 28, fontWeight: 600, lineHeight: 1.1, letterSpacing: "-0.374px", color: "#101828" }}>
                        Batches &amp; Teams
                    </p>
                    <p className="ims-mock__panel-sub" style={{ marginTop: 6 }}>
                        6 batches · 14 teams · 8 group managers
                    </p>
                </div>
                <span className="ims-mock__link">Manage</span>
            </div>

            <div className="ims-mock__grid">
                <StatCard title="Teams" subtitle="Every team sits inside one batch">
                    <ul className="col-span-full flex flex-col">
                        {TEAMS.map((team) => (
                            <li key={team.name} className="ims-mock__row">
                                <Avatar initials={team.name.slice(1, 3).toUpperCase()} />
                                <span className="ims-mock__row-id">
                                    <span className="ims-mock__row-name block truncate">{team.name}</span>
                                    <span className="ims-mock__row-meta block truncate">
                                        {team.interns} interns · {team.batch}
                                    </span>
                                </span>
                                <span className="ims-mock__row-meta hidden sm:inline">{team.manager}</span>
                                <Badge tone="ok">Group Manager</Badge>
                            </li>
                        ))}
                    </ul>
                </StatCard>
            </div>
        </Screen>
    );
}

/* ==========================================================================
   Feature visuals — compact fragments for the Key Features tile
   ========================================================================== */

const DOC_STATES: ReadonlyArray<VerificationStatus> = ["APPROVED", "APPROVED", "PENDING", "NOT_SUBMITTED"];

export function DocumentsFeature() {
    return (
        <div className="ims-light-scope">
            <ul className="ims-feature__list">
                {ONBOARDING_DOCUMENTS.map((doc, index) => {
                    const status = DOC_STATES[index] ?? "NOT_SUBMITTED";
                    return (
                        <li key={doc.type} className="ims-feature__item">
                            <span className="ims-feature__item-name">{doc.label}</span>
                            <Badge tone={VERIFICATION_TONES[status]}>{VERIFICATION_LABELS[status]}</Badge>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

export function ScoreFeature() {
    return (
        <div className="ims-light-scope">
            <div className="ims-feature__score">
                <span className="ims-feature__score-value">
                    92<em>/100</em>
                </span>
                <span className="ims-feature__item-name">Score</span>
            </div>
            <div className="ims-feature__bar">
                <span style={{ width: "92%" }} />
            </div>
        </div>
    );
}

const TICKETS: ReadonlyArray<{ title: string; status: TicketStatus }> = [
    { title: "Cannot upload marksheet", status: "SCRUTINY" },
    { title: "Attendance not recorded", status: "RESOLVED" },
    { title: "Batch code not working", status: "REJECT" },
];

const TICKET_TONE: Record<TicketStatus, "warn" | "ok" | "bad"> = {
    SCRUTINY: "warn",
    RESOLVED: "ok",
    REJECT: "bad",
};

export function TicketsFeature() {
    return (
        <div className="ims-light-scope">
            <ul className="ims-feature__list">
                {TICKETS.map((ticket) => (
                    <li key={ticket.title} className="ims-feature__item">
                        <span className="ims-feature__item-name">{ticket.title}</span>
                        <Badge tone={TICKET_TONE[ticket.status]}>{TICKET_STATUS_LABELS[ticket.status]}</Badge>
                    </li>
                ))}
            </ul>
        </div>
    );
}

const ACTIVITY: ReadonlyArray<{ state: string; note: string; color: string }> = [
    { state: "Active", note: "Login in last 48 hours", color: "var(--c-ok-solid)" },
    { state: "Idle", note: "48–72 hours", color: "var(--c-warn-solid)" },
    { state: "Inactive", note: "72 hours or more", color: "var(--c-bad-solid)" },
];

export function ActivityFeature() {
    return (
        <div className="ims-light-scope">
            <ul className="ims-feature__list">
                {ACTIVITY.map((entry) => (
                    <li key={entry.state} className="ims-feature__item">
                        <span className="flex items-center gap-2.5">
                            <span className="ims-feature__dot" style={{ background: entry.color }} aria-hidden="true" />
                            <span className="ims-feature__item-name">{entry.state}</span>
                        </span>
                        <span className="ims-mock__row-meta">{entry.note}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
