import { useCallback, useEffect, useState, type ReactNode } from "react"
import { differenceInCalendarDays, format, intervalToDuration, isFuture, isPast } from "date-fns"
import { getBatchOverview, getDocumentViewUrl, getVerificationRequests, submitDocumentDecision } from "../../../services/verification.service"
import { getBatches } from "../../../services/batch.service"
import { getApiErrorMessage, getApiErrorStatus } from "../../../services/onboarding.service"
import { useToast } from "../../../context/ToastContext"
import TopBar from "../../../component/intern-dashboard/Topbar"
import { INTERNSHIP_OPTIONS } from "../../../data/intern-dashboard.data"
import { useNavigate, useParams } from "react-router-dom"
import { logout } from "../../../services/auth.service"
import { useAuthStore } from "../../../store/auth.store"
import type { DocType } from "../../../types/types"
import type { BatchStaffView } from "../../../types/batch.types"
import Salutation from "../../../component/intern-dashboard/Salutation"

/* ----------------------------- Types ----------------------------- */

type BatchResponse = {
    id: string
    name: string
    /** ISO strings from JSON — every usage wraps them in `new Date(...)`. */
    startDate: string
    endDate: string
    /** HR owners — staff view only (absent for public/INTERN views). */
    hr?: { id: string; username: string; email: string }[]
    /** Member counts — staff view only. */
    counts?: { interns: number; teams: number }
}

type InternDocument = {
    id: string
    label: string // e.g. "Aadhar Card"
    url: string
    verified: boolean
    /** Backend doc key — used to mint a presigned view URL. */
    docType: DocType
    /** "pdf" → static card, "image" → presigned preview, null → not uploaded. */
    fileType: "pdf" | "image" | null
    /** False when the intern never uploaded this document. */
    uploaded: boolean
}

type InternRequest = {
    id: string
    name: string
    email: string
    documents: InternDocument[]
}

type Paginated<T> = {
    items: T[]
    total: number
    page: number
    limit: number
}

type Decision = "ACCEPTED" | "REJECTED"

/** A document opened in the preview modal (page-level state). */
type PreviewTarget = { doc: InternDocument; userId: string; internName: string }

/* --------------------------- API services --------------------------- */

// GET /documents/requests/:batchId — pending verification queue.
const fetchRequests = async (batchId: string, page: number, limit: number): Promise<Paginated<InternRequest>> => {
    const res = await getVerificationRequests(batchId, page, limit)
    return {
        items: res.data.map((r) => ({
            id: r.id,
            name: r.name,
            email: r.email,
            documents: r.documents.map((d) => ({
                // Unique per doc — the backend row id repeats across the 4 tiles.
                id: `${r.id}-${d.docType}`,
                label: d.label,
                url: d.url ?? "",
                verified: d.verified,
                docType: d.docType,
                fileType: d.fileType,
                uploaded: d.uploaded,
            })),
        })),
        total: res.total,
        page: res.page,
        limit: res.limit,
    }
}

// PATCH /documents/users/:userId/review — applies to all uploaded documents.
const submitDecision = async (requestId: string, decision: Decision, reason?: string): Promise<void> => {
    await submitDocumentDecision(requestId, decision, reason)
}

/* ------------------------- Constants/helpers ------------------------ */

const PAGE_SIZE = 5

// Touch devices (phones/tablets) get an "Open full document" action: their
// engines — notably iOS Safari — only render the FIRST page of an embedded
// PDF in an <iframe>, while desktop browsers scroll all pages inside it.
const isTouchDevice =
    typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches

const initials = (name: string) =>
    name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase()

const getStatus = (b: BatchResponse) => {
    if (isFuture(new Date(b.startDate))) return { label: "Upcoming", color: "#F79009" }
    if (isPast(new Date(b.endDate))) return { label: "Completed", color: "#12B76A" }
    return { label: "Ongoing", color: "#2563EB" }
}

const getDurationLabel = (b: BatchResponse) => {
    const d = intervalToDuration({ start: new Date(b.startDate), end: new Date(b.endDate) })
    const months = (d.years ?? 0) * 12 + (d.months ?? 0)
    return months > 0 ? `${months} month${months > 1 ? "s" : ""}` : `${d.days ?? 0} days`
}

const getCountdownLabel = (b: BatchResponse) => {
    const days = differenceInCalendarDays(new Date(b.startDate), new Date())
    if (days > 0) return `${days} day${days > 1 ? "s" : ""} to go`
    if (days === 0) return "Starts today"
    return "Started"
}

/* ----------------------------- Icons ----------------------------- */

const Icon = ({ d, size = 18, stroke = "#101828", sw = 1.125 }: { d: string; size?: number; stroke?: string; sw?: number }) => (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none" className="shrink-0">
        <path d={d} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
)

const CalendarIcon = () => (
    <Icon d="M6 1.5V3.75M12 1.5V3.75M2.25 6.75H15.75M3.75 2.25H14.25C15.0784 2.25 15.75 2.92157 15.75 3.75V14.25C15.75 15.0784 15.0784 15.75 14.25 15.75H3.75C2.92157 15.75 2.25 15.0784 2.25 14.25V3.75C2.25 2.92157 2.92157 2.25 3.75 2.25Z" />
)
const ClockIcon = () => (
    <Icon d="M9 4.5V9L12 10.5M16.5 9C16.5 13.1421 13.1421 16.5 9 16.5C4.85786 16.5 1.5 13.1421 1.5 9C1.5 4.85786 4.85786 1.5 9 1.5C13.1421 1.5 16.5 4.85786 16.5 9Z" />
)
const UsersIcon = () => (
    <Icon d="M12 15.75V14.25C12 13.4544 11.6839 12.6913 11.1213 12.1287C10.5587 11.5661 9.79565 11.25 9 11.25H4.5C3.70435 11.25 2.94129 11.5661 2.37868 12.1287C1.81607 12.6913 1.5 13.4544 1.5 14.25V15.75M12 2.34595C12.6433 2.51272 13.213 2.8884 13.6198 3.41399C14.0265 3.93959 14.2471 4.58536 14.2471 5.24995C14.2471 5.91453 14.0265 6.5603 13.6198 7.0859C13.213 7.6115 12.6433 7.98717 12 8.15395M16.5 15.7499V14.2499C16.4995 13.5852 16.2783 12.9395 15.871 12.4141C15.4638 11.8888 14.8936 11.5136 14.25 11.3474M9.75 5.25C9.75 6.90685 8.40685 8.25 6.75 8.25C5.09315 8.25 3.75 6.90685 3.75 5.25C3.75 3.59315 5.09315 2.25 6.75 2.25C8.40685 2.25 9.75 3.59315 9.75 5.25Z" />
)
const CheckIcon = ({ size = 20, stroke = "#12B76A" }: { size?: number; stroke?: string }) => (
    <Icon size={size} stroke={stroke} sw={1.5} d={size === 24 ? "M20 6L9 17L4 12" : "M16.6673 5L7.50065 14.1667L3.33398 10"} />
)
const CloseIcon = () => <Icon size={24} stroke="#fff" sw={1.5} d="M18 6L6 18M6 6L18 18" />
const ExternalIcon = () => (
    <Icon size={24} sw={1.5} d="M21 9V3H15M21 3L10 14M18 13V19C18 19.5304 17.7893 20.0391 17.4142 20.4142C17.0391 20.7893 16.5304 21 16 21H5C4.46957 21 3.96086 20.7893 3.58579 20.4142C3.21071 20.0391 3 19.5304 3 19V8C3 7.46957 3.21071 6.96086 3.58579 6.58579C3.96086 6.21071 4.46957 6 5 6H11" />
)

/* --------------------------- Components --------------------------- */

const BatchHeader = ({ batch, total, viewerName }: { batch: BatchResponse; total: number; viewerName?: string }) => {
    const status = getStatus(batch)
    // HR owners come from the backend; when the batch has no owner yet, fall
    // back to the signed-in HR (at minimum a member of this batch).
    const hrLabel = batch.hr?.length ? batch.hr.map((h) => h.username).join(", ") : viewerName
    const memberCount = batch.counts?.interns ?? 0
    return (
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-10">
            <div className="flex flex-col gap-2">
                <div className="flex items-center gap-4">
                    <h1 className="font-inter text-2xl font-bold leading-8 text-[#101828] dark:text-[#e9eef9] md:text-[32px] md:leading-10">{batch.name}</h1>
                    <span className="flex items-center gap-1 font-inter text-sm font-medium" style={{ color: status.color }}>
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                            <circle cx="8" cy="8" r="3" fill={status.color} />
                        </svg>
                        {status.label}
                    </span>
                </div>
                <div className="flex flex-col gap-3 font-inter text-sm text-[#101828] dark:text-[#e9eef9] md:flex-row md:flex-wrap md:items-center md:gap-6">
                    <span className="flex items-center gap-2">
                        <CalendarIcon />
                        {format(new Date(batch.startDate), "MMM d, yyyy")} - {format(new Date(batch.endDate), "MMM d, yyyy")} ({getDurationLabel(batch)})
                    </span>
                    <span className="flex items-center gap-2"><ClockIcon />{getCountdownLabel(batch)}</span>
                    <span className="flex items-center gap-2"><UsersIcon />{memberCount} member{memberCount === 1 ? "" : "s"}</span>
                    {hrLabel && (
                        <span className="flex items-center gap-2">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-b from-[#2563EB] to-[#153885] text-sm font-semibold text-white">HR</span>
                            {hrLabel} (HR)
                        </span>
                    )}
                </div>
            </div>

            <div className="flex w-fit items-center gap-4 rounded-2xl border border-[#F1F3F6] dark:border-[#2e384a] bg-white dark:bg-[#121826] px-6 py-4 shadow-[0_0_12px_rgba(0,0,0,0.02)] md:px-8 md:py-[22px]">
                <p className="font-inter text-lg font-semibold text-[#98A2B3] dark:text-[#8f9cb2] md:text-xl md:leading-7">Total requests</p>
                <p className="font-jetBrainsMono text-[56px] font-bold leading-[74px] not-italic text-[#101828] dark:text-[#e9eef9]">{total}</p>
            </div>
        </div>
    )
}

const DocTile = ({ doc, userId, onOpen }: { doc: InternDocument; userId: string; onOpen: (doc: InternDocument) => void }) => {
    // Images get a short-lived presigned URL; PDFs never request one.
    const canPreview = doc.uploaded && doc.fileType !== "pdf"
    const [previewUrl, setPreviewUrl] = useState<string | null>(null)
    const [previewFailed, setPreviewFailed] = useState(false)

    useEffect(() => {
        if (!canPreview) return
        let cancelled = false
        getDocumentViewUrl(userId, doc.docType)
            .then((url) => { if (!cancelled) setPreviewUrl(url) })
            .catch(() => { if (!cancelled) setPreviewFailed(true) })
        return () => { cancelled = true }
    }, [canPreview, doc.docType, userId])

    let body: ReactNode
    if (!doc.uploaded) {
        body = (
            <div className="flex h-[125px] w-[125px] items-center justify-center rounded-lg bg-[#F1F3F6] md:h-[150px] md:w-[150px] dark:bg-[#1a2130]">
                <span className="font-inter text-xs font-medium text-[#98A2B3] dark:text-[#8f9cb2]">Not uploaded</span>
            </div>
        )
    } else if (canPreview && previewUrl && !previewFailed) {
        body = (
            <img
                src={previewUrl}
                alt={doc.label}
                onError={() => setPreviewFailed(true)}
                className="h-[125px] w-[125px] rounded-lg object-cover md:h-[150px] md:w-[150px]"
            />
        )
    } else if (canPreview && !previewFailed) {
        body = (
            <div className="flex h-[125px] w-[125px] items-center justify-center rounded-lg bg-[#F1F3F6] md:h-[150px] md:w-[150px] dark:bg-[#1a2130]">
                <span className="animate-pulse font-inter text-xs text-[#98A2B3] dark:text-[#8f9cb2]">Loading…</span>
            </div>
        )
    } else {
        // PDFs (and failed image previews): static card, never an <img>.
        body = (
            <div className="flex h-[125px] w-[125px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#D0D5DD] bg-[#F1F3F6] md:h-[150px] md:w-[150px] dark:border-[#2e384a] dark:bg-[#1a2130]">
                <span className="font-inter text-xs font-semibold uppercase text-[#667085] dark:text-[#a3b0c7]">
                    {doc.fileType === "pdf" ? "PDF" : "No preview"}
                </span>
                <span className="px-2 text-center font-inter text-[11px] text-[#98A2B3] dark:text-[#8f9cb2]">
                    {doc.fileType === "pdf" ? "PDF document" : "Preview unavailable"}
                </span>
            </div>
        )
    }

    return (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-[#F8F9FB] p-3 dark:bg-[#151c28]">
            {body}
            <button
                type="button"
                onClick={() => onOpen(doc)}
                disabled={!doc.uploaded}
                className="flex cursor-pointer items-center gap-1 whitespace-nowrap font-inter text-sm text-[#12B76A] dark:text-[#6ce9a6] disabled:cursor-not-allowed disabled:opacity-50"
            >
                {doc.label}
                {doc.verified && <CheckIcon />}
            </button>
            <button
                type="button"
                onClick={() => onOpen(doc)}
                disabled={!doc.uploaded}
                className="flex cursor-pointer items-center gap-1 px-4 py-2 font-inter text-base font-semibold text-[#101828] dark:text-[#e9eef9] md:hidden disabled:cursor-not-allowed disabled:opacity-50"
            >
                View <ExternalIcon />
            </button>
        </div>
    )
}

const RequestRow = ({ req, busy, onDecide, onOpen }: { req: InternRequest; busy: boolean; onDecide: (id: string, d: Decision) => void; onOpen: (doc: InternDocument) => void }) => (
    <div className="flex flex-col gap-6 md:flex-row md:items-center md:gap-10">
        <div className="flex flex-col items-center gap-6 md:w-[315px] md:shrink-0 md:gap-8">
            <div className="flex w-full items-center gap-4">
                <div className="flex h-[100px] w-[100px] shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#B2DDFF] to-[#6B8599] font-inter text-2xl font-bold text-white md:text-[32px]">
                    {initials(req.name)}
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                    <p className="font-inter text-base font-semibold text-[#101828] dark:text-[#e9eef9] md:text-lg">{req.name}</p>
                    <p className="truncate font-inter text-sm font-medium text-[#101828] dark:text-[#e9eef9] underline">{req.email}</p>
                </div>
            </div>
            <div className="flex items-center gap-8 md:gap-6">
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecide(req.id, "ACCEPTED")}
                    className="flex cursor-pointer items-center gap-1 rounded-lg bg-[#12B76A] px-6 py-3 font-inter text-base font-semibold text-white disabled:opacity-60"
                >
                    Accept <CheckIcon size={24} stroke="#fff" />
                </button>
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecide(req.id, "REJECTED")}
                    className="flex cursor-pointer items-center gap-1 rounded-lg bg-[#F04438] px-6 py-3 font-inter text-base font-semibold text-white disabled:opacity-60"
                >
                    Reject <CloseIcon />
                </button>
            </div>
        </div>

        <div className="grid grid-cols-2 gap-4 md:flex md:flex-1 md:gap-6 [&>div]:md:flex-1">
            {req.documents.map((doc) => <DocTile key={doc.id} doc={doc} userId={req.id} onOpen={onOpen} />)}
        </div>
    </div>
)

const RowSkeleton = () => (
    <div className="flex animate-pulse flex-col gap-6 md:flex-row md:items-center md:gap-16">
        <div className="flex items-center gap-4 md:w-[315px]">
            <div className="h-[100px] w-[100px] rounded-full bg-[#F1F3F6] dark:bg-[#1a2130]" />
            <div className="flex flex-col gap-2"><div className="h-4 w-32 rounded bg-[#F1F3F6] dark:bg-[#1a2130]" /><div className="h-3 w-40 rounded bg-[#F1F3F6] dark:bg-[#1a2130]" /></div>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-4 md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-[200px] rounded-xl bg-[#F8F9FB] dark:bg-[#151c28]" />)}
        </div>
    </div>
)

const Pagination = ({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (p: number) => void }) => {
    if (totalPages <= 1) return null
    const btn = "min-w-9 cursor-pointer rounded-lg border border-[#F1F3F6] dark:border-[#2e384a] px-3 py-2 font-inter text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40"
    return (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button className={`${btn} text-[#101828] dark:text-[#e9eef9]`} disabled={page === 1} onClick={() => onChange(page - 1)}>Prev</button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                    key={p}
                    onClick={() => onChange(p)}
                    className={`${btn} ${p === page ? "border-[#2563EB] bg-[#2563EB] text-white" : "text-[#101828] dark:text-[#e9eef9]"}`}
                >
                    {p}
                </button>
            ))}
            <button className={`${btn} text-[#101828] dark:text-[#e9eef9]`} disabled={page === totalPages} onClick={() => onChange(page + 1)}>Next</button>
        </div>
    )
}

/* ----------------------------- Page chrome ----------------------------- */

const BackIcon = () => <Icon d="M15 18L9 12L15 6" size={16} sw={1.5} />

/**
 * Greeting + profile/logout bar shared by both layers of the verification
 * flow (batch list and batch queue), so the two screens are visually one
 * page.
 */
const VerificationChrome = () => {
    const navigate = useNavigate()
    const clearAuth = useAuthStore((s) => s.clearAuth)
    const viewerName = useAuthStore((s) => s.user?.username)
    const [isLoggingOut, setIsLoggingOut] = useState(false)

    const handleLogout = async () => {
        if (isLoggingOut) return
        setIsLoggingOut(true)

        try {
            await logout()
        } catch {
            // The local session is cleared below even when the request fails.
        } finally {
            clearAuth()
        }

        navigate('/auth/login', { replace: true })
    }

    return (
        <header className="mx-4 mt-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-4 md:mx-10 md:ml-[50px]">
            <Salutation name={viewerName ?? "friend"} />
            <TopBar
                options={INTERNSHIP_OPTIONS}
                userInitials={initials(viewerName ?? "friend")}
                status="Active"
                onViewProfile={() => navigate('/profile')}
                onLogout={handleLogout}
            />
        </header>
    )
}

/* ------------------------------ Page ------------------------------ */

/**
 * Second layer: the verification queue of ONE batch, addressed by the route
 * (`/hr/verification/:batchId`) so a refresh, back button or shared link
 * lands on the same batch instead of falling back to the HR's own.
 */
const VerificationScreen = ({ batchId }: { batchId: string }) => {
    const [batchDetails, setBatchDetails] = useState<BatchResponse | null>(null)
    const [requests, setRequests] = useState<InternRequest[]>([])
    const [page, setPage] = useState(1)
    const [total, setTotal] = useState(0)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [busyId, setBusyId] = useState<string | null>(null)
    const [rejectTarget, setRejectTarget] = useState<string | null>(null)
    const [rejectReason, setRejectReason] = useState("")
    const [preview, setPreview] = useState<PreviewTarget | null>(null)
    // Object URL of the file loaded into the preview modal (blob, same-origin).
    const [previewUrl, setPreviewUrl] = useState<string | null>(null)
    const viewerName = useAuthStore((s) => s.user?.username);
    const { addToast } = useToast();
    const navigate = useNavigate();

    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

    useEffect(() => {
        // The batch comes from the route (`/hr/verification/:batchId`), so a
        // refresh, the back button or a shared link all land on the same
        // screen. The wrapper keys this component by batch id, so switching
        // batches remounts it: queue, pagination and loading state start
        // fresh with the batch instead of leaking the previous one's.
        let cancelled = false
        getBatchOverview(batchId)
            .then((batch) => { if (!cancelled) setBatchDetails(batch) })
            .catch((err) => {
                if (cancelled) return
                setLoading(false)
                setError(
                    getApiErrorStatus(err) === 404
                        ? "Batch not found — it may be archived, or you may not have access to it."
                        : "Failed to load batch details",
                )
            })
        return () => { cancelled = true }
    }, [batchId])

    const loadRequests = useCallback(async () => {
        if (!batchDetails) return
        setLoading(true)
        setError(null)
        try {
            const res = await fetchRequests(batchDetails.id, page, PAGE_SIZE)
            setRequests(res.items)
            setTotal(res.total)
        } catch {
            setError("Failed to load requests")
        } finally {
            setLoading(false)
        }
    }, [batchDetails, page])

    useEffect(() => { loadRequests() }, [loadRequests])

    const handleDecision = async (id: string, decision: Decision, reason?: string) => {
        // Rejecting asks for a reason first (modal at the bottom of the page).
        if (decision === "REJECTED" && !reason) {
            setRejectTarget(id)
            setRejectReason("")
            return
        }
        setBusyId(id)
        try {
            await submitDecision(id, decision, reason)
            // refetch so pagination/total stay accurate; step back if the page empties
            if (requests.length === 1 && page > 1) setPage((p) => p - 1)
            else await loadRequests()
            addToast(
                decision === "ACCEPTED" ? "All documents approved." : "Documents rejected.",
                decision === "ACCEPTED" ? "success" : "warning",
                undefined,
                decision === "ACCEPTED" ? "Approved" : "Rejected",
            )
            setRejectTarget(null)
            setRejectReason("")
        } catch (err) {
            // Keep the modal open on failure so the reason isn't lost.
            addToast(getApiErrorMessage(err, "Action failed, please try again"), "error", 5000, "Review failed")
        } finally {
            setBusyId(null)
        }
    }

    const confirmReject = () => {
        if (!rejectTarget || !rejectReason.trim()) return
        void handleDecision(rejectTarget, "REJECTED", rejectReason.trim())
    }

    const openPreview = (userId: string, internName: string, doc: InternDocument) => {
        if (!doc.uploaded) return
        setPreviewUrl(null) // clear any previous blob so the modal shows "Loading…"
        setPreview({ doc, userId, internName })
    }

    const closePreview = useCallback(() => {
        setPreview(null)
        setPreviewUrl(null) // the effect below revokes the object URL
    }, [])

    // Mint a fresh presigned URL (60s) and read it into a blob so the modal
    // renders inline: the backend signs `Content-Disposition: attachment`,
    // which would force a download if the URL were opened directly. The
    // bucket's CORS allows this GET from the app origin.
    useEffect(() => {
        if (!preview) return
        let cancelled = false
        getDocumentViewUrl(preview.userId, preview.doc.docType)
            .then((url) => fetch(url))
            .then((response) => {
                if (!response.ok) throw new Error(`Preview fetch failed with ${response.status}`)
                return response.blob()
            })
            .then((blob) => { if (!cancelled) setPreviewUrl(URL.createObjectURL(blob)) })
            .catch(() => {
                if (cancelled) return
                setPreview(null)
                addToast("Could not open this document. Please try again.", "error", 5000, "Open failed")
            })
        return () => { cancelled = true }
    }, [preview, addToast])

    // Free each object URL when it is replaced or the page unmounts.
    useEffect(() => () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl)
    }, [previewUrl])

    // Escape closes the preview modal.
    useEffect(() => {
        if (!preview) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") closePreview()
        }
        document.addEventListener("keydown", onKeyDown)
        return () => document.removeEventListener("keydown", onKeyDown)
    }, [preview, closePreview])

    // Same-origin blob URL + `download` → saves with a readable name and
    // never hits the 60s presigned expiry.
    const handleDownload = async () => {
        if (!preview || !previewUrl) return
        try {
            const segments = preview.doc.url.split(".")
            const fallback = preview.doc.fileType === "pdf" ? "pdf" : "file"
            const last = segments[segments.length - 1]
            const ext = segments.length > 1 && last ? last.toLowerCase() : fallback
            const anchor = document.createElement("a")
            anchor.href = previewUrl
            anchor.download = `${preview.doc.label}.${ext}`
            document.body.appendChild(anchor)
            anchor.click()
            anchor.remove()
        } catch {
            addToast("Could not download this document. Please try again.", "error", 5000, "Download failed")
        }
    }

    return (
        <div>
            <VerificationChrome />
            <div className="flex flex-col gap-6 px-4 py-6 md:px-8">
                <button
                    type="button"
                    onClick={() => navigate("/hr/verification")}
                    className="flex w-fit cursor-pointer items-center gap-1.5 font-inter text-sm font-semibold text-[#2563EB] dark:text-[#7fa6ff] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 dark:focus-visible:ring-[#7fa6ff]/35"
                >
                    <BackIcon />
                    All batches
                </button>

                {batchDetails && <BatchHeader batch={batchDetails} total={total} viewerName={viewerName} />}

                {error && <p className="rounded-lg bg-[#FEF3F2] dark:bg-[#33151a] px-4 py-3 font-inter text-sm text-[#F04438] dark:text-[#ff9ca0]">{error}</p>}

                <div className="flex flex-col gap-6 rounded-xl bg-white dark:bg-[#121826] p-4 shadow-[0_0_12px_rgba(0,0,0,0.02)] md:px-16 md:py-6">
                    {loading ? (
                        Array.from({ length: 3 }, (_, i) => <RowSkeleton key={i} />)
                    ) : requests.length === 0 ? (
                        <p className="py-16 text-center font-inter text-sm text-[#98A2B3] dark:text-[#8f9cb2]">No pending requests</p>
                    ) : (
                        requests.map((r) => (
                            <RequestRow
                                key={r.id}
                                req={r}
                                busy={busyId === r.id}
                                onDecide={handleDecision}
                                onOpen={(doc) => openPreview(r.id, r.name, doc)}
                            />
                        ))
                    )}
                    <Pagination page={page} totalPages={totalPages} onChange={setPage} />
                </div>
            </div>

            {rejectTarget && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="reject-reason-title"
                >
                    <div className="w-full max-w-sm rounded-xl border border-[#F1F3F6] bg-white p-5 shadow-xl dark:border-[#2e384a] dark:bg-[#121826]">
                        <h2
                            id="reject-reason-title"
                            className="font-inter text-base font-semibold text-[#101828] dark:text-[#e9eef9]"
                        >
                            Reason for rejection
                        </h2>
                        <p className="mt-1 font-inter text-sm text-[#667085] dark:text-[#a3b0c7]">
                            The intern will see this message with their documents.
                        </p>
                        <textarea
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            maxLength={500}
                            rows={3}
                            autoFocus
                            placeholder="Required — e.g. The Aadhaar scan is blurry"
                            className="mt-3 w-full resize-none rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 font-inter text-sm text-[#101828] outline-none focus:border-[#2563EB] dark:focus:border-[#7fa6ff] dark:border-[#2e384a] dark:bg-[#151c28] dark:text-[#e9eef9] dark:placeholder:text-[#78859b]"
                        />
                        <p className="mt-1 text-right font-inter text-xs text-[#98A2B3] dark:text-[#78859b]">
                            {rejectReason.trim().length}/500
                        </p>
                        <div className="mt-4 flex justify-end gap-3">
                            <button
                                type="button"
                                onClick={() => { setRejectTarget(null); setRejectReason("") }}
                                disabled={busyId !== null}
                                className="cursor-pointer rounded-lg border border-[#D0D5DD] px-4 py-2 font-inter text-sm font-semibold text-[#344054] disabled:opacity-60 dark:border-[#2e384a] dark:text-[#c9d3e3]"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={confirmReject}
                                disabled={busyId !== null || !rejectReason.trim()}
                                className="cursor-pointer rounded-lg bg-[#F04438] px-4 py-2 font-inter text-sm font-semibold text-white disabled:opacity-60"
                            >
                                {busyId === rejectTarget ? "Rejecting…" : "Reject documents"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {preview && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="doc-preview-title"
                >
                    <div className="flex w-full max-w-2xl flex-col gap-4 rounded-xl border border-[#F1F3F6] bg-white p-4 shadow-xl dark:border-[#2e384a] dark:bg-[#121826] md:max-w-3xl md:p-5">
                        <div className="flex min-w-0 flex-col gap-1">
                            <h2
                                id="doc-preview-title"
                                className="truncate font-inter text-base font-semibold text-[#101828] dark:text-[#e9eef9]"
                            >
                                {preview.doc.label}
                            </h2>
                            <p className="truncate font-inter text-sm text-[#667085] dark:text-[#a3b0c7]">
                                {preview.internName}
                                {preview.doc.fileType && (
                                    <span className="ml-2 rounded bg-[#F1F3F6] px-1.5 py-0.5 text-xs font-medium uppercase text-[#667085] dark:bg-[#1a2130] dark:text-[#8f9cb2]">
                                        {preview.doc.fileType}
                                    </span>
                                )}
                            </p>
                        </div>

                        <div className="flex min-h-[240px] items-center justify-center overflow-hidden rounded-lg bg-[#F8F9FB] p-2 dark:bg-[#151c28] md:min-h-[360px]">
                            {!previewUrl ? (
                                <span className="animate-pulse font-inter text-sm text-[#98A2B3] dark:text-[#8f9cb2]">Loading…</span>
                            ) : preview.doc.fileType === "pdf" ? (
                                <iframe
                                    src={previewUrl}
                                    title={preview.doc.label}
                                    className="h-[55vh] w-full border-0 md:h-[58vh]"
                                />
                            ) : preview.doc.fileType === "image" ? (
                                <img
                                    src={previewUrl}
                                    alt={preview.doc.label}
                                    className="max-h-[55vh] w-auto max-w-full object-contain md:max-h-[58vh]"
                                />
                            ) : (
                                <span className="px-4 text-center font-inter text-sm text-[#667085] dark:text-[#a3b0c7]">
                                    Preview unavailable — use Download to save this file.
                                </span>
                            )}
                        </div>

                        {isTouchDevice && preview.doc.fileType === "pdf" && previewUrl && (
                            <div className="flex flex-col gap-2">
                                <p className="font-inter text-xs text-[#667085] dark:text-[#a3b0c7]">
                                    This preview shows the first page only — open the full document to scroll through every page.
                                </p>
                                <a
                                    href={previewUrl}
                                    className="flex w-full cursor-pointer items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2.5 font-inter text-sm font-semibold text-white"
                                >
                                    Open full document
                                </a>
                            </div>
                        )}

                        <div className="flex flex-wrap justify-end gap-3">
                            <button
                                type="button"
                                onClick={closePreview}
                                autoFocus
                                className="cursor-pointer rounded-lg border border-[#D0D5DD] px-4 py-2 font-inter text-sm font-semibold text-[#344054] dark:border-[#2e384a] dark:text-[#c9d3e3]"
                            >
                                Close
                            </button>
                            <button
                                type="button"
                                onClick={handleDownload}
                                disabled={!previewUrl}
                                className="cursor-pointer rounded-lg bg-[#2563EB] px-4 py-2 font-inter text-sm font-semibold text-white disabled:opacity-60"
                            >
                                Download
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

/* ---------------------------- Batch list ---------------------------- */

/**
 * First layer of `/hr/verification`: every batch the signed-in HR is
 * assigned to. The server scopes `GET /batch` for HR to batches they own or
 * belong to, so this list is exactly what they may verify — nothing is
 * filtered client-side. Picking a card deep-links into that batch's screen.
 */
const BatchPicker = () => {
    const navigate = useNavigate()
    const [batches, setBatches] = useState<BatchStaffView[]>([])
    const [total, setTotal] = useState(0)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
        getBatches({ page: 1, limit: 100, archived: "exclude", sortBy: "startDate", order: "desc" })
            .then((res) => {
                if (cancelled) return
                setBatches(res.items)
                setTotal(res.meta.total)
                setError(null)
            })
            .catch(() => { if (!cancelled) setError("Failed to load your batches") })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [])

    return (
        <div>
            <VerificationChrome />
            <div className="flex flex-col gap-6 px-4 py-6 md:px-8">
                <div className="flex flex-col gap-1">
                    <h1 className="font-inter text-2xl font-bold leading-8 text-[#101828] dark:text-[#e9eef9] md:text-[32px] md:leading-10">
                        Verification
                    </h1>
                    <p className="font-inter text-sm text-[#667085] dark:text-[#a3b0c7]">
                        Select a batch to review its pending document requests.
                    </p>
                </div>

                {error && (
                    <p className="rounded-lg bg-[#FEF3F2] dark:bg-[#33151a] px-4 py-3 font-inter text-sm text-[#F04438] dark:text-[#ff9ca0]">{error}</p>
                )}

                {loading ? (
                    <div className="flex flex-col gap-4">
                        {Array.from({ length: 3 }, (_, i) => (
                            <div key={i} className="h-28 animate-pulse rounded-xl bg-white dark:bg-[#121826] shadow-[0_0_12px_rgba(0,0,0,0.02)]" />
                        ))}
                    </div>
                ) : batches.length === 0 ? (
                    <div className="rounded-xl bg-white dark:bg-[#121826] p-10 text-center shadow-[0_0_12px_rgba(0,0,0,0.02)]">
                        <p className="font-inter text-base font-semibold text-[#101828] dark:text-[#e9eef9]">No batches yet</p>
                        <p className="mt-1 font-inter text-sm text-[#98A2B3] dark:text-[#8f9cb2]">
                            Batches you are assigned to will appear here.
                        </p>
                    </div>
                ) : (
                    <>
                        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                            {batches.map((batch) => {
                                const status = getStatus(batch)
                                return (
                                    <button
                                        key={batch.id}
                                        type="button"
                                        onClick={() => navigate(`/hr/verification/${batch.id}`)}
                                        className="flex cursor-pointer flex-col gap-3 rounded-xl border border-[#F1F3F6] dark:border-[#2e384a] bg-white dark:bg-[#121826] p-5 text-left shadow-[0_0_12px_rgba(0,0,0,0.02)] transition-shadow hover:shadow-[0_0_16px_rgba(37,99,235,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 dark:focus-visible:ring-[#7fa6ff]/35"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <p className="min-w-0 truncate font-inter text-base font-semibold text-[#101828] dark:text-[#e9eef9]">
                                                {batch.name}
                                            </p>
                                            <span
                                                className="flex shrink-0 items-center gap-1.5 font-inter text-xs font-medium"
                                                style={{ color: status.color }}
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className="size-2 rounded-full"
                                                    style={{ backgroundColor: status.color }}
                                                />
                                                {status.label}
                                            </span>
                                        </div>

                                        <p className="flex items-center gap-2 font-inter text-sm text-[#667085] dark:text-[#a3b0c7]">
                                            <CalendarIcon />
                                            {format(new Date(batch.startDate), "MMM d, yyyy")} -{" "}
                                            {format(new Date(batch.endDate), "MMM d, yyyy")} ({getDurationLabel(batch)})
                                        </p>

                                        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-inter text-sm text-[#667085] dark:text-[#a3b0c7]">
                                            <span className="flex items-center gap-2">
                                                <ClockIcon />
                                                {getCountdownLabel(batch)}
                                            </span>
                                            <span className="flex items-center gap-2">
                                                <UsersIcon />
                                                {batch.counts?.interns ?? 0} member
                                                {(batch.counts?.interns ?? 0) === 1 ? "" : "s"}
                                            </span>
                                        </div>

                                        <span className="font-inter text-sm font-semibold text-[#2563EB] dark:text-[#7fa6ff]">
                                            Open verification →
                                        </span>
                                    </button>
                                )
                            })}
                        </div>

                        {total > batches.length && (
                            <p className="font-inter text-xs text-[#98A2B3] dark:text-[#8f9cb2]">
                                Showing the first {batches.length} of {total} batches.
                            </p>
                        )}
                    </>
                )}
            </div>
        </div>
    )
}

/**
 * `/hr/verification` — the HR's batch list; `/hr/verification/:batchId` —
 * that batch's verification screen. Both are the same sidebar entry, and the
 * id in the route means refresh / back / deep links never silently fall
 * back to a different batch.
 */
const HrVerification = () => {
    const { batchId } = useParams<{ batchId: string }>()
    // Keyed by batch id: switching batches remounts the screen, so its
    // queue, pagination and loading state reset with the batch instead of
    // another batch's requests briefly rendering under the new header.
    return batchId ? <VerificationScreen key={batchId} batchId={batchId} /> : <BatchPicker />
}

export default HrVerification