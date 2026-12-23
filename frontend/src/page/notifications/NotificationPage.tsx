import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { parseISO, isValid, format } from "date-fns";
import TopBar from "../../component/intern-dashboard/Topbar";
import { INTERNSHIP_OPTIONS } from "../../data/intern-dashboard.data";
import { useAuthStore } from "../../store/auth.store";
import { logout } from "../../services/auth.service";
import PageHeading from "../../component/header/PageHeading";
import {
    fetchNotifications,
    markNotificationRead,
    deleteNotification,
    onNotificationEvent,
} from "../../services/notification.service";
// TODO: set the correct path to your toast context file
import { useToast } from "../../context/ToastContext";

const PAGE_LIMIT = 10;

type NotificationItem = {
    id: string;
    title: string;
    message: string;
    isRead: boolean;
    link?: string | null;
    createdAt: string;
};

/** Compact relative time: "Just now", "5m ago", "3h ago", "2d ago", then "12 Dec" / "12 Dec 2025". */
const formatCompactTime = (isoString?: string | null) => {
    if (!isoString) return "";
    const date = parseISO(isoString);
    if (!isValid(date)) return "";

    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (seconds < 60) return "Just now"; // also covers small clock skew (negative values)

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;

    return format(date, date.getFullYear() === new Date().getFullYear() ? "d MMM" : "d MMM yyyy");
};

const formatFullTime = (isoString?: string | null) => {
    if (!isoString) return undefined;
    const date = parseISO(isoString);
    return isValid(date) ? format(date, "d MMM yyyy, h:mm a") : undefined;
};

const getPageItems = (page: number, total: number): (number | string)[] => {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    if (page <= 4) return [1, 2, 3, 4, 5, "ellipsis-end", total];
    if (page >= total - 3) return [1, "ellipsis-start", total - 4, total - 3, total - 2, total - 1, total];
    return [1, "ellipsis-start", page - 1, page, page + 1, "ellipsis-end", total];
};

const YouAreAllCaughtUp = () => {
    return (
        <>
            <div className="inline-flex flex-col items-center gap-2.5">
                <div className="flex justify-center items-center w-[100px] h-[100px]">
                    <div className="shrink-0 w-[100px] h-[100px] overflow-hidden relative">
                        <div className="w-2.5 h-[17px] absolute left-3 top-3">
                            <svg
                                width="9"
                                height="11"
                                viewBox="0 0 9 11"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-1 h-[9px] absolute left-[3px] top-0.5 "
                            >
                                <path
                                    d="M4.78255 2.093C4.28109 1.10883 3.07674 0.717508 2.09256 1.21897C1.10838 1.72044 0.717064 2.92479 1.21853 3.90897L3.48848 8.364C3.98994 9.34818 5.1943 9.73949 6.17847 9.23803C7.16265 8.73657 7.55397 7.53222 7.05251 6.54804L4.78255 2.093Z"
                                    fill="white"
                                    strokeWidth="2"
                                    stroke="#98A2B3"
                                />
                            </svg>
                            <svg
                                width="11"
                                height="9"
                                viewBox="0 0 11 9"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-[9px] h-1 absolute left-0.5 top-2.5 "
                            >
                                <path
                                    d="M8.35446 3.58122L3.93972 1.23387C2.96445 0.715301 1.75345 1.08554 1.23488 2.06082C0.716321 3.03609 1.08656 4.24709 2.06184 4.76566L6.47657 7.11301C7.45185 7.63158 8.66285 7.26134 9.18141 6.28606C9.69998 5.31078 9.32974 4.09979 8.35446 3.58122Z"
                                    fill="white"
                                    strokeWidth="2"
                                    stroke="#98A2B3"
                                />
                            </svg>
                        </div>
                        <div className="w-16 h-[76px] absolute left-3 top-[13px]">
                            <svg
                                width="10"
                                height="11"
                                viewBox="0 0 10 11"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-2.5 h-[11px] absolute left-[27px] top-0 "
                            >
                                <path
                                    d="M0 11V5C0 3.67392 0.526784 2.40215 1.46447 1.46447C2.40215 0.526784 3.67392 0 5 0C6.32608 0 7.59785 0.526784 8.53553 1.46447C9.47322 2.40215 10 3.67392 10 5V11H0Z"
                                    fill="#98A2B3"
                                />
                            </svg>
                            <svg
                                width="18"
                                height="18"
                                viewBox="0 0 18 18"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-[18px] h-[18px] absolute left-[23px] top-[58px] "
                            >
                                <path
                                    d="M9 18C13.9706 18 18 13.9706 18 9C18 4.02944 13.9706 0 9 0C4.02944 0 0 4.02944 0 9C0 13.9706 4.02944 18 9 18Z"
                                    fill="#98A2B3"
                                />
                            </svg>
                            <svg
                                width="67"
                                height="61"
                                viewBox="0 0 67 61"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-16 h-[59px] absolute left-0 top-2 "
                            >
                                <path
                                    d="M33.1621 1C18.5621 1 9.16207 12.9 9.16207 27V35C9.16207 42.8 6.76207 48.2 2.16207 52.9C1.59643 53.4925 1.2164 54.2375 1.06877 55.0432C0.921143 55.849 1.01236 56.6803 1.33119 57.4349C1.65002 58.1894 2.18254 58.8343 2.86321 59.2901C3.54387 59.7458 4.34295 59.9926 5.16207 60H61.1621C61.9812 59.9926 62.7803 59.7458 63.4609 59.2901C64.1416 58.8343 64.6741 58.1894 64.993 57.4349C65.3118 56.6803 65.403 55.849 65.2554 55.0432C65.1077 54.2375 64.7277 53.4925 64.1621 52.9C59.5621 48.2 57.1621 42.8 57.1621 35V27C57.1621 12.9 47.7621 1 33.1621 1Z"
                                    fill="white"
                                    strokeWidth="2"
                                    strokeLinejoin="round"
                                    stroke="#98A2B3"
                                />
                            </svg>
                        </div>
                        <div className="w-[25px] h-[25px] absolute left-16 top-[19px]">
                            <svg
                                width="27"
                                height="27"
                                viewBox="0 0 27 27"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-[25px] h-[25px] absolute left-0 top-0 "
                            >
                                <path
                                    d="M13.5 26C20.4036 26 26 20.4036 26 13.5C26 6.59644 20.4036 1 13.5 1C6.59644 1 1 6.59644 1 13.5C1 20.4036 6.59644 26 13.5 26Z"
                                    fill="white"
                                    strokeWidth="2"
                                    stroke="#98A2B3"
                                />
                            </svg>
                            <svg
                                width="5"
                                height="12"
                                viewBox="0 0 5 12"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-[3px] h-[9px] absolute left-[11px] top-1 "
                            >
                                <path
                                    d="M3.8 2.4C3.8 1.6268 3.1732 1 2.4 1C1.6268 1 1 1.6268 1 2.4V8.9C1 9.6732 1.6268 10.3 2.4 10.3C3.1732 10.3 3.8 9.6732 3.8 8.9V2.4Z"
                                    fill="white"
                                    strokeWidth="2"
                                    stroke="#98A2B3"
                                />
                            </svg>
                            <svg
                                width="6"
                                height="6"
                                viewBox="0 0 6 6"
                                fill="none"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-[3px] h-[3px] absolute left-[11px] top-[17px] "
                            >
                                <path
                                    d="M2.6 4.2C3.48365 4.2 4.2 3.48366 4.2 2.6C4.2 1.71635 3.48365 1 2.6 1C1.71634 1 1 1.71635 1 2.6C1 3.48366 1.71634 4.2 2.6 4.2Z"
                                    fill="white"
                                    strokeWidth="2"
                                    stroke="#98A2B3"
                                />
                            </svg>
                        </div>
                    </div>
                </div>
                <p className="text-[#98A2B3] dark:text-[#8f9cb2] font-inter text-base font-medium leading-6">
                    You are all caught up
                </p>
            </div>
        </>
    );
};

const FilterTab = ({
    activeTab,
    onChange,
}: {
    activeTab: boolean;
    onChange: (all: boolean) => void;
}) => {
    return (
        <div className="flex justify-center md:justify-start">
            <div className="relative mt-10 md:ml-10 grid w-fit grid-cols-2 rounded-xl bg-[#F1F3F6] dark:bg-[#1a2130] p-2 md:text-[20px]">
                {/* Sliding white background pill */}
                <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-2 bottom-2 left-2 w-[calc(50%-0.5rem)] rounded-xl bg-white dark:bg-[#232b3b] shadow-xs transition-transform duration-500 ease-in-out ${activeTab ? "translate-x-0" : "translate-x-full"
                        }`}
                />

                <button
                    type="button"
                    onClick={() => onChange(true)}
                    className="relative z-10 cursor-pointer rounded-xl px-4 py-2 text-center whitespace-nowrap transition-colors duration-300"
                >
                    All Notifications
                </button>

                <button
                    type="button"
                    onClick={() => onChange(false)}
                    className="relative z-10 cursor-pointer rounded-xl px-4 py-2 text-center whitespace-nowrap transition-colors duration-300"
                >
                    Unread Notifications
                </button>
            </div>
        </div>
    );
};

const TrashIcon = () => (
    <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
    >
        <path
            d="M16 6V5.2C16 4.0799 16 3.51984 15.782 3.09202C15.5903 2.71569 15.2843 2.40973 14.908 2.21799C14.4802 2 13.9201 2 12.8 2H11.2C10.0799 2 9.51984 2 9.09202 2.21799C8.71569 2.40973 8.40973 2.71569 8.21799 3.09202C8 3.51984 8 4.0799 8 5.2V6M10 11.5V16.5M14 11.5V16.5M3 6H21M19 6V17.2C19 18.8802 19 19.7202 18.673 20.362C18.3854 20.9265 17.9265 21.3854 17.362 21.673C16.7202 22 15.8802 22 14.2 22H9.8C8.11984 22 7.27976 22 6.63803 21.673C6.07354 21.3854 5.6146 20.9265 5.32698 20.362C5 19.7202 5 18.8802 5 17.2V6"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
    </svg>
);

const NotificationRow = ({
    item,
    busy,
    onMarkRead,
    onDelete,
}: {
    item: NotificationItem;
    busy: boolean;
    onMarkRead: (id: string) => void;
    onDelete: (id: string) => void;
}) => (
    <li className="flex items-start gap-1 sm:gap-3">
        {/* Unread dot (space reserved when read so text stays aligned) */}
        <span className="flex h-6 w-3 shrink-0 items-center justify-center sm:w-6" aria-hidden="true">
            {!item.isRead && (
                <span className="h-[6px] w-[6px] rounded-full bg-linear-to-b from-[#915505] to-[#F79009]" />
            )}
        </span>

        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-3 sm:flex-nowrap sm:items-start sm:gap-6">
            {/* On mobile this wrapper dissolves so the link and actions share one row */}
            <div className="contents sm:flex sm:min-w-0 sm:flex-1 sm:flex-col sm:items-start sm:gap-3">
                <div className="flex w-full min-w-0 flex-col items-start gap-1 sm:flex-row sm:gap-6">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <p className="wrap-break-word text-base leading-6 font-bold text-[#101828] dark:text-[#e9eef9]">
                            {item.title}
                        </p>
                        <p className="wrap-break-word text-sm leading-5 text-[#101828] dark:text-[#e9eef9]">
                            {item.message}
                        </p>
                    </div>
                    <time
                        dateTime={item.createdAt}
                        title={formatFullTime(item.createdAt)}
                        className="shrink-0 text-xs leading-5 font-medium whitespace-nowrap text-[#475467] dark:text-[#b6c2d5] sm:w-24 sm:pt-0.5 sm:text-right sm:text-sm"
                    >
                        {formatCompactTime(item.createdAt)}
                    </time>
                </div>

                {item.link && (
                    <Link
                        to={item.link}
                        className="inline-flex w-fit cursor-pointer items-center justify-center rounded-lg bg-[#F1F3F6] dark:bg-[#1a2130] px-4 py-2 text-sm leading-5 font-semibold text-[#101828] dark:text-[#e9eef9] text-nowrap transition-colors hover:bg-[#E4E7EC] dark:hover:bg-[#232b3b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#101828] dark:focus-visible:outline-[#e9eef9] sm:px-6 sm:py-3"
                    >
                        Open link
                    </Link>
                )}
            </div>

            {/* Wide enough for "Mark as read" + delete so it never overlaps the time column */}
            <div className="flex items-center gap-1 max-sm:ml-auto sm:w-36 sm:shrink-0 sm:justify-end">
                {!item.isRead && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onMarkRead(item.id)}
                        className="cursor-pointer rounded-lg px-2 py-2 text-sm leading-5 font-semibold text-[#101828] dark:text-[#e9eef9] text-nowrap transition-colors hover:text-[#475467] dark:hover:text-[#b6c2d5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#101828] dark:focus-visible:outline-[#e9eef9] disabled:cursor-not-allowed disabled:opacity-50 sm:py-3"
                    >
                        Mark as read
                    </button>
                )}
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDelete(item.id)}
                    aria-label={`Delete notification: ${item.title}`}
                    className="cursor-pointer rounded-lg p-2 text-[#475467] dark:text-[#b6c2d5] transition-colors hover:bg-[#FEF3F2] dark:hover:bg-[#33151a] hover:text-[#F04438] dark:hover:text-[#ff9ca0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#101828] dark:focus-visible:outline-[#e9eef9] disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <TrashIcon />
                </button>
            </div>
        </div>
    </li>
);

const Pagination = ({
    page,
    totalPages,
    disabled,
    onChange,
}: {
    page: number;
    totalPages: number;
    disabled: boolean;
    onChange: (page: number) => void;
}) => {
    const base =
        "inline-flex h-10 cursor-pointer items-center justify-center rounded-lg text-sm leading-5 font-semibold text-[#101828] dark:text-[#e9eef9] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#101828] dark:focus-visible:outline-[#e9eef9] disabled:cursor-not-allowed disabled:opacity-50";
    const navBtn = `${base} bg-[#F1F3F6] dark:bg-[#1a2130] px-4 hover:bg-[#E4E7EC] dark:hover:bg-[#232b3b]`;

    return (
        <nav aria-label="Notifications pagination" className="mt-8 flex items-center justify-center gap-2">
            <button
                type="button"
                className={navBtn}
                disabled={disabled || page <= 1}
                onClick={() => onChange(page - 1)}
            >
                Previous
            </button>

            {/* Mobile: compact indicator */}
            <span className="px-2 text-sm font-medium text-[#475467] dark:text-[#b6c2d5] sm:hidden">
                {page} / {totalPages}
            </span>

            {/* Desktop: numbered pages */}
            <ul className="hidden items-center gap-1 sm:flex">
                {getPageItems(page, totalPages).map((item) =>
                    typeof item === "number" ? (
                        <li key={item}>
                            <button
                                type="button"
                                disabled={disabled}
                                aria-label={`Page ${item}`}
                                aria-current={item === page ? "page" : undefined}
                                onClick={() => item !== page && onChange(item)}
                                className={`${base} min-w-10 px-2 ${item === page ? "bg-[#F1F3F6] dark:bg-[#1a2130]" : "hover:bg-[#F1F3F6] dark:hover:bg-[#1a2130]"}`}
                            >
                                {item}
                            </button>
                        </li>
                    ) : (
                        <li key={item} aria-hidden="true" className="px-1 text-[#98A2B3] dark:text-[#8f9cb2]">
                            …
                        </li>
                    )
                )}
            </ul>

            <button
                type="button"
                className={navBtn}
                disabled={disabled || page >= totalPages}
                onClick={() => onChange(page + 1)}
            >
                Next
            </button>
        </nav>
    );
};

const NotificationPage = () => {
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [showAll, setShowAll] = useState(true);
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [refreshKey, setRefreshKey] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
    const listTopRef = useRef<HTMLElement>(null);

    const clearAuth = useAuthStore((s) => s.clearAuth);
    const viewerName = useAuthStore((s) => s.user?.username);
    const { addToast } = useToast();
    const navigate = useNavigate();

    const initials = (name: string) =>
        name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase();

    // The server already applies the unread filter, so the list is used as-is.
    const visible = notifications;

    const setBusy = (id: string, busy: boolean) =>
        setBusyIds((prev) => {
            const next = new Set(prev);
            if (busy) next.add(id);
            else next.delete(id);
            return next;
        });

    // Server-side pagination. `cancelled` drops stale responses when the page changes mid-request.
    useEffect(() => {
        let cancelled = false;

        (async () => {
            setLoading(true);
            setError(false);
            try {
                const res = await fetchNotifications(page, PAGE_LIMIT, showAll ? undefined : false);
                if (cancelled) return;

                const { notifications: list, pagination } = res.data.data;
                const pages = Math.max(pagination.totalPages, 1);

                // Current page no longer exists (e.g. last item deleted) -> step back.
                if (list.length === 0 && page > pages) {
                    setPage(pages);
                    return;
                }

                setNotifications(list);
                setTotalPages(pages);
            } catch {
                if (cancelled) return;
                setError(true);
                addToast("Could not load notifications. Please try again.", "error", 3000, "Failed to load");
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [page, refreshKey, showAll, addToast]);

    const handleFilterChange = useCallback(
        (all: boolean) => {
            if (all === showAll) return;
            setShowAll(all);
            setPage(1);
            setNotifications([]); // avoid flashing the other tab's items while loading
        },
        [showAll]
    );

    // Refetch after an item leaves the current page; step back if the page became empty.
    const refillCurrentPage = () => {
        if (notifications.length === 1 && page > 1) setPage(page - 1);
        else setRefreshKey((k) => k + 1);
    };

    const handlePageChange = useCallback((next: number) => {
        setPage(next);
        listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, []);

    const handleMarkRead = async (id: string) => {
        setBusy(id, true);
        try {
            await markNotificationRead(id);
            addToast("Notification marked as read.", "success", 2000, "Marked as read");
            if (showAll) {
                setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
            } else {
                // On the Unread tab the item leaves the list, so refill the page from the server.
                setNotifications((prev) => prev.filter((n) => n.id !== id));
                refillCurrentPage();
            }
        } catch {
            addToast("Could not mark notification as read.", "error", 3000, "Action failed");
        } finally {
            setBusy(id, false);
        }
    };

    const handleDelete = async (id: string) => {
        setBusy(id, true);
        try {
            await deleteNotification(id);
            setNotifications((prev) => prev.filter((n) => n.id !== id));
            addToast("Notification deleted.", "success", 2000, "Deleted");
            refillCurrentPage();
        } catch {
            addToast("Could not delete notification.", "error", 3000, "Action failed");
        } finally {
            setBusy(id, false);
        }
    };

    const handleViewProfile = () => {
        navigate("/profile");
    };

    const handleLogout = async () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);

        try {
            await logout();
        } catch {
            // The local session is cleared below even when the request fails.
        } finally {
            clearAuth();
        }

        navigate("/auth/login", { replace: true });
    };

    const isInitialLoad = loading && notifications.length === 0 && !error;
    const isInitialError = error && notifications.length === 0;

    useEffect(() => {
        return onNotificationEvent((e) => {
            if (e.type === "resync") return setRefreshKey((k) => k + 1);

            if (e.type === "created") {
                if (page !== 1) return; // newest-first, so only page 1 changes (toast already told them)
                if (notifications.some((n) => n.id === e.notification.id)) return;
                return setRefreshKey((k) => k + 1); // refetch keeps totals, order and filters correct
            }

            if (e.type === "updated") {
                const local = notifications.find((n) => n.id === e.notification.id);
                if (!local || local.isRead === e.notification.isRead) return; // not here, or we caused it
                if (showAll) {
                    setNotifications((prev) => prev.map((n) => (n.id === e.notification.id ? e.notification : n)));
                } else {
                    setRefreshKey((k) => k + 1); // on the Unread tab it should leave the list
                }
                return;
            }

            if (e.type === "deleted") {
                if (!notifications.some((n) => n.id === e.id)) return; // we already removed it
                setNotifications((prev) => prev.filter((n) => n.id !== e.id));
                setRefreshKey((k) => k + 1);
            }
        });
    }, [page, showAll, notifications]);

    return (
        <>
            <div className="flex min-h-screen flex-col">
                <header className="mx-4 mt-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-4 md:mx-10 md:ml-[50px]">
                    <PageHeading name="Notifications" />
                    <TopBar
                        options={INTERNSHIP_OPTIONS}
                        userInitials={initials(viewerName ?? "friend")}
                        status="Active"
                        onViewProfile={handleViewProfile}
                        onLogout={handleLogout}
                    />
                </header>

                <FilterTab activeTab={showAll} onChange={handleFilterChange} />

                <section
                    ref={listTopRef}
                    aria-label="Notifications list"
                    aria-busy={loading}
                    className="mx-4 mt-6 mb-10 w-auto max-w-[1030px] scroll-mt-6 rounded-3xl bg-white dark:bg-[#121826] p-4 shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)] sm:p-6 md:mr-10 md:ml-[50px]"
                >
                    {isInitialLoad ? (
                        <div className="flex min-h-[320px] items-center justify-center text-sm font-medium text-[#98A2B3] dark:text-[#8f9cb2]">
                            Loading notifications...
                        </div>
                    ) : isInitialError ? (
                        <div className="flex min-h-[320px] flex-col items-center justify-center gap-4 text-center">
                            <p className="text-base font-medium text-[#475467] dark:text-[#b6c2d5]">
                                Something went wrong while loading your notifications.
                            </p>
                            <button
                                type="button"
                                onClick={() => setRefreshKey((k) => k + 1)}
                                className="cursor-pointer rounded-lg bg-[#F1F3F6] dark:bg-[#1a2130] px-6 py-3 text-sm leading-5 font-semibold text-[#101828] dark:text-[#e9eef9] transition-colors hover:bg-[#E4E7EC] dark:hover:bg-[#232b3b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#101828] dark:focus-visible:outline-[#e9eef9]"
                            >
                                Try again
                            </button>
                        </div>
                    ) : visible.length === 0 ? (
                        <div className="flex min-h-[320px] items-center justify-center">
                            <YouAreAllCaughtUp />
                        </div>
                    ) : (
                        <ul
                            className={`flex flex-col gap-6 transition-opacity sm:gap-10 ${loading ? "pointer-events-none opacity-50" : ""
                                }`}
                        >
                            {visible.map((n) => (
                                <NotificationRow
                                    key={n.id}
                                    item={n}
                                    busy={busyIds.has(n.id)}
                                    onMarkRead={handleMarkRead}
                                    onDelete={handleDelete}
                                />
                            ))}
                        </ul>
                    )}

                    {totalPages > 1 && !isInitialLoad && !isInitialError && (
                        <Pagination
                            page={page}
                            totalPages={totalPages}
                            disabled={loading}
                            onChange={handlePageChange}
                        />
                    )}
                </section>
            </div>
        </>
    );
};

export default NotificationPage;