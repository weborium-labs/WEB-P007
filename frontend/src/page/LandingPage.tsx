import {
    useEffect,
    useRef,
    useState,
    type FormEvent,
    type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import {
    ActivityFeature,
    AdminDashboardScreen,
    AttendanceScreen,
    DocumentsFeature,
    InternDashboardScreen,
    ScoreFeature,
    TasksScreen,
    TeamsScreen,
    TicketsFeature,
} from "../component/landing/ProductVisuals";
import "./landing.css";

/* ==========================================================================
   IMS by Weborium Labs: product landing page (WEB-P007)

   Visual system: DESIGN.md (Apple design analysis) — edge-to-edge tiles
   alternating white / parchment / near-black, SF Pro Display headlines with
   negative tracking, a single Action Blue (#0066cc) accent, pill CTAs, and
   exactly one shadow reserved for product renders. All styling lives in
   `./landing.css`, scoped under `.ims-landing`, so authenticated dashboards
   and auth pages are untouched.

   Environment variables (all optional):
   - VITE_SITE_URL                       canonical origin, e.g. https://ims.weborium.com
   - VITE_GOOGLE_SITE_VERIFICATION       token from Google Search Console
   - VITE_CONTACT_EMAIL                  fallback mailbox shown on form errors
   ========================================================================== */

const SITE_NAME = "IMS by Weborium Labs";
const SEO_TITLE = "IMS by Weborium Labs | Internship management software";
const SEO_DESCRIPTION =
    "IMS is the internship management system from Weborium Labs. Run batches, teams, document checks, tasks, attendance, leave, scores and tickets in one place. Launching soon.";

const cn = (...parts: Array<string | false | null | undefined>) =>
    parts.filter(Boolean).join(" ");

/* ==========================================================================
   Content
   ========================================================================== */

const NAV_LINKS = [
    { id: "features", label: "Features" },
    { id: "how-it-works", label: "How It Works" },
] as const;

const SHOWCASES = [
    {
        id: "showcase-dashboard",
        eyebrow: "The dashboard",
        title: "The whole programme, at a glance.",
        lead: "Admins and HR open IMS to every batch, account and number in one view.",
        tone: "dark" as const,
    },
    {
        id: "showcase-tasks",
        eyebrow: "Task management",
        title: "Work that moves.",
        lead: "Assign, review and close — every task carries its owner, team and deadline.",
        tone: "light" as const,
    },
    {
        id: "showcase-attendance",
        eyebrow: "Attendance & leaves",
        title: "Attendance that keeps itself.",
        lead: "One record per intern, per day. Approved leave updates it automatically.",
        tone: "parchment" as const,
    },
    {
        id: "showcase-teams",
        eyebrow: "Team operations",
        title: "Batches and teams, organised.",
        lead: "Spin up a batch, split it into teams, assign group managers. Repeat every cohort.",
        tone: "dark-2" as const,
    },
] as const;

const FEATURES: Array<{
    title: string;
    body: string;
    visual: ReactNode;
}> = [
    {
        title: "Document checks with a paper trail",
        body: "HR reviews Aadhaar, PAN and marksheets, and every decision records who acted and when.",
        visual: <DocumentsFeature />,
    },
    {
        title: "Scores everyone can trust",
        body: "HR records scores, interns see their own, and every change keeps its history.",
        visual: <ScoreFeature />,
    },
    {
        title: "Tickets with an outcome",
        body: "Raise an issue with attachments and follow it from scrutiny to resolved.",
        visual: <TicketsFeature />,
    },
    {
        title: "Activity on autopilot",
        body: "An hourly job flags quiet interns and deactivates stale accounts, with every change logged.",
        visual: <ActivityFeature />,
    },
];

const STEPS = [
    {
        n: "01",
        title: "Register and pick a batch",
        body: "Interns sign up with Google, choose an open batch and upload documents. HR approves or rejects with a reason.",
    },
    {
        n: "02",
        title: "Start when the batch starts",
        body: "Login opens on the batch start date. Interns land in a team with tasks, chat and attendance in one workspace.",
    },
    {
        n: "03",
        title: "Track the batch to the end",
        body: "Group managers mark attendance and assign work, HR approves leave and scores, and analytics show every team.",
    },
] as const;

const ROLES: ReadonlyArray<{ mark: string; name: string; tagline: string }> = [
    { mark: "IN", name: "Intern", tagline: "Know what to do today and where you stand." },
    { mark: "GM", name: "GPM", tagline: "Lead your team without chasing spreadsheets." },
    { mark: "HR", name: "HR", tagline: "Own the batch from first document to last score." },
    { mark: "AD", name: "Admin", tagline: "Full control, with an audit log behind it." },
];

/* ==========================================================================
   Helpers
   ========================================================================== */

function scrollToId(id: string) {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    window.history.replaceState(null, "", `#${id}`);
}

/**
 * Writes title, meta, Open Graph, canonical, Google Search Console
 * verification and JSON-LD at runtime. For the strongest Search Console
 * result, also copy the verification meta tag into index.html.
 */
function useSeo() {
    useEffect(() => {
        const created: Element[] = [];
        const origin =
            (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/+$/, "") ||
            window.location.origin;
        const url = `${origin}/`;

        const setMeta = (attr: "name" | "property", key: string, content: string) => {
            let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
            if (!el) {
                el = document.createElement("meta");
                el.setAttribute(attr, key);
                document.head.appendChild(el);
                created.push(el);
            }
            el.setAttribute("content", content);
        };

        document.documentElement.lang = "en";
        setMeta("name", "description", SEO_DESCRIPTION);
        setMeta("name", "robots", "index, follow, max-image-preview:large");
        setMeta("name", "theme-color", "#000000");
        setMeta("name", "application-name", SITE_NAME);

        const verification = import.meta.env.VITE_GOOGLE_SITE_VERIFICATION as string | undefined;
        if (verification) setMeta("name", "google-site-verification", verification);

        setMeta("property", "og:type", "website");
        setMeta("property", "og:site_name", SITE_NAME);
        setMeta("property", "og:title", SEO_TITLE);
        setMeta("property", "og:description", SEO_DESCRIPTION);
        setMeta("property", "og:url", url);
        setMeta("property", "og:image", `${origin}/og-image.png`);
        setMeta("property", "og:image:alt", "IMS by Weborium Labs, internship management software");
        setMeta("name", "twitter:card", "summary_large_image");
        setMeta("name", "twitter:title", SEO_TITLE);
        setMeta("name", "twitter:description", SEO_DESCRIPTION);
        setMeta("name", "twitter:image", `${origin}/og-image.png`);

        let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
        if (!canonical) {
            canonical = document.createElement("link");
            canonical.rel = "canonical";
            document.head.appendChild(canonical);
            created.push(canonical);
        }
        canonical.href = url;

        const graph = {
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "Organization",
                    "@id": `${origin}/#organization`,
                    name: "Weborium Labs",
                    url: origin,
                },
                {
                    "@type": "WebSite",
                    "@id": `${origin}/#website`,
                    url,
                    name: SITE_NAME,
                    publisher: { "@id": `${origin}/#organization` },
                },
                {
                    "@type": "SoftwareApplication",
                    name: "IMS",
                    alternateName: SITE_NAME,
                    applicationCategory: "BusinessApplication",
                    operatingSystem: "Web",
                    description: SEO_DESCRIPTION,
                    publisher: { "@id": `${origin}/#organization` },
                },
            ],
        };
        const script = document.createElement("script");
        script.type = "application/ld+json";
        script.text = JSON.stringify(graph);
        document.head.appendChild(script);
        created.push(script);

        return () => created.forEach((el) => el.remove());
    }, []);
}

function Reveal({
    children,
    delay = 0,
    className = "",
}: {
    children: ReactNode;
    delay?: number;
    className?: string;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState(() => typeof IntersectionObserver === "undefined");

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        if (typeof IntersectionObserver === "undefined") return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setShown(true);
                    observer.disconnect();
                }
            },
            { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    return (
        <div
            ref={ref}
            style={{ transitionDelay: shown ? `${delay}ms` : "0ms" }}
            className={cn(
                "transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]",
                "motion-reduce:translate-y-0 motion-reduce:transition-opacity",
                shown ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0",
                className,
            )}
        >
            {children}
        </div>
    );
}

/* The real Weborium wordmark — reused from the previous landing. */
function WeboriumMark({ fill = "#ffffff" }: { fill?: string }) {
    return (
        <span className="flex h-[31px] w-16 flex-col items-center justify-start">
            <svg
                aria-hidden="true"
                width="64"
                height="22"
                viewBox="0 0 64 22"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="block h-[22px] w-16 shrink-0"
            >
                <path
                    d="M0.402758 0.0311155C2.32776 -0.0185223 4.75919 0.122124 6.60123 0.0230223C10.7039 -0.197673 10.9035 1.16443 12.6446 4.27796L16.0409 10.3875C15.5636 11.2797 14.993 12.1706 14.5112 13.0611C13.8342 14.3125 13.1759 15.5829 12.5157 16.8437L10.8098 20.1226C8.39245 15.5512 5.93797 10.9996 3.44663 6.46798C2.28386 4.33199 1.19562 2.21496 0 0.0848846C0.111457 0.0196723 0.26111 0.0354655 0.402758 0.0311155Z"
                    transform="translate(9 0)"
                    fill={fill}
                />
                <path
                    d="M12.039 0.00109893C12.9474 -0.031964 13.3963 0.68672 13.7931 1.389C15.0156 3.55506 16.4151 5.79429 17.5183 8.0182C16.5963 9.7621 15.5929 11.493 14.6614 13.2363L12.6459 17.0002C12.324 17.6075 11.8946 18.3684 11.6096 18.9748C10.607 21.1095 9.82286 21.1383 7.64084 21.1348L5.55 21.1322L0 21.1335C0.674266 19.9258 1.35401 18.5554 2.00531 17.3212L7.42175 6.99447L9.19305 3.6562C9.6876 2.73353 10.1454 1.83217 10.7662 0.986504C11.1607 0.449188 11.3425 0.146402 12.039 0.00109893Z"
                    transform="translate(20 0)"
                    fill={fill}
                />
                <path
                    d="M12.8571 0.0157408C13.2108 0.00173259 13.6006 0.00677846 13.9569 0.0113464C16.3279 0.041886 18.7232 -0.0391612 21.0915 0.026399C20.502 1.16694 19.8164 2.36081 19.2017 3.49887L14.9679 11.3689L12.3142 16.3368C11.8383 17.2382 10.631 19.7954 10.0102 20.4153C9.03792 21.3859 7.52007 21.1453 6.26281 21.1401C3.037 21.1614 3.05963 21.0422 1.55396 18.2515L0 15.3745C0.393274 14.5745 0.985797 13.5735 1.4204 12.7738C2.09906 11.5235 2.7986 10.1933 3.5138 8.96904C3.87097 9.51697 4.38214 10.5215 4.72103 11.1327C5.91652 8.90796 7.12549 6.6904 8.34795 4.48023C8.76819 3.71726 9.21759 2.93023 9.62696 2.16413C10.3717 0.769965 11.2549 0.109666 12.8571 0.0157408Z"
                    transform="translate(35 0)"
                    fill={fill}
                />
            </svg>
            <span
                className="-mt-px whitespace-nowrap text-[7px] font-semibold leading-[8px] tracking-[-0.03em]"
                style={{ color: fill }}
            >
                Weborium Labs
            </span>
        </span>
    );
}

/* ==========================================================================
   Global nav — {component.global-nav}: true black, 44px, nav-link type
   ========================================================================== */

function Nav() {
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);

    useEffect(() => {
        document.body.style.overflow = open ? "hidden" : "";
        return () => {
            document.body.style.overflow = "";
        };
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [open]);

    const go = (id: string) => {
        setOpen(false);
        window.setTimeout(() => scrollToId(id), open ? 250 : 0);
    };

    return (
        <header className="ims-nav">
            <div className="ims-nav__inner">
                <a
                    href="#top"
                    onClick={(event) => {
                        event.preventDefault();
                        window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="ims-nav__brand"
                    aria-label="IMS by Weborium Labs, back to top"
                >
                    <WeboriumMark fill="#ffffff" />
                    <span className="ims-nav__product">IMS</span>
                </a>

                <nav className="ims-nav__links" aria-label="Primary">
                    {NAV_LINKS.map((link) => (
                        <a
                            key={link.id}
                            href={`#${link.id}`}
                            className="ims-nav__link"
                            onClick={(event) => {
                                event.preventDefault();
                                go(link.id);
                            }}
                        >
                            {link.label}
                        </a>
                    ))}
                    <button
                        type="button"
                        className="ims-nav__link"
                        onClick={() => navigate("/auth/login")}
                    >
                        Sign In
                    </button>
                    <button
                        type="button"
                        className="ims-btn ims-btn--nav"
                        onClick={() => navigate("/auth/signup")}
                    >
                        Get Started
                    </button>
                </nav>

                <button
                    type="button"
                    className="ims-nav__toggle"
                    aria-label={open ? "Close menu" : "Open menu"}
                    aria-expanded={open}
                    aria-controls="ims-mobile-menu"
                    onClick={() => setOpen((value) => !value)}
                >
                    <span aria-hidden="true" />
                    <span aria-hidden="true" />
                </button>
            </div>

            <div
                id="ims-mobile-menu"
                className={cn("ims-nav__tray", open && "is-open")}
                inert={!open}
            >
                {NAV_LINKS.map((link) => (
                    <button
                        key={link.id}
                        type="button"
                        className="ims-tray__link"
                        onClick={() => go(link.id)}
                    >
                        {link.label}
                    </button>
                ))}
                <div className="ims-tray__actions">
                    <button
                        type="button"
                        className="ims-btn ims-btn--primary"
                        onClick={() => {
                            setOpen(false);
                            navigate("/auth/signup");
                        }}
                    >
                        Get Started
                    </button>
                    <button
                        type="button"
                        className="ims-btn ims-btn--secondary"
                        onClick={() => {
                            setOpen(false);
                            navigate("/auth/login");
                        }}
                    >
                        Sign In
                    </button>
                </div>
            </div>
        </header>
    );
}

/* ==========================================================================
   Hero — {component.product-tile-light} stack
   ========================================================================== */

function Hero() {
    const navigate = useNavigate();

    return (
        <section className="ims-tile ims-tile--light ims-hero" id="top">
            <div className="ims-tile__inner ims-hero__inner">
                <Reveal>
                    <p className="ims-eyebrow">IMS by Weborium Labs</p>
                    <h1 className="ims-hero-title">Run internships without the spreadsheets.</h1>
                    <p className="ims-hero__lead">
                        Onboarding, batches, teams, tasks, attendance and scores — one system for every role.
                    </p>
                    <div className="ims-hero__actions">
                        <button
                            type="button"
                            className="ims-btn ims-btn--primary ims-btn--lg"
                            onClick={() => navigate("/auth/signup")}
                        >
                            Get Started
                        </button>
                        <button
                            type="button"
                            className="ims-btn ims-btn--secondary ims-btn--lg"
                            onClick={() => scrollToId("showcase-dashboard")}
                        >
                            See the product
                        </button>
                    </div>
                </Reveal>

                <Reveal delay={120} className="ims-hero__render">
                    <InternDashboardScreen />
                </Reveal>
            </div>
        </section>
    );
}

/* ==========================================================================
   Product showcase — four edge-to-edge tiles
   ========================================================================== */

function ShowcaseHead({
    eyebrow,
    title,
    lead,
    align = "center",
}: {
    eyebrow: string;
    title: string;
    lead: string;
    align?: "center" | "left";
}) {
    return (
        <header className={cn("ims-tile__head", align === "left" && "ims-tile__head--left")}>
            <p className="ims-eyebrow">{eyebrow}</p>
            <h2 className="ims-title">{title}</h2>
            <p className="ims-tile__lead">{lead}</p>
        </header>
    );
}

function ShowcaseSection({
    id,
    eyebrow,
    title,
    lead,
    tone,
    children,
    split = false,
}: {
    id: string;
    eyebrow: string;
    title: string;
    lead: string;
    tone: "dark" | "light" | "parchment" | "dark-2";
    children: ReactNode;
    split?: boolean;
}) {
    const toneClass =
        tone === "dark"
            ? "ims-tile--dark"
            : tone === "dark-2"
                ? "ims-tile--dark-2"
                : tone === "parchment"
                    ? "ims-tile--parchment"
                    : "ims-tile--light";

    if (split) {
        return (
            <section id={id} className={cn("ims-tile", toneClass)}>
                <div className="ims-tile__inner ims-tile__inner--split">
                    <Reveal>
                        <ShowcaseHead eyebrow={eyebrow} title={title} lead={lead} align="left" />
                    </Reveal>
                    <Reveal delay={80}>{children}</Reveal>
                </div>
            </section>
        );
    }

    return (
        <section id={id} className={cn("ims-tile", toneClass)}>
            <div className="ims-tile__inner">
                <Reveal>
                    <ShowcaseHead eyebrow={eyebrow} title={title} lead={lead} />
                </Reveal>
                <Reveal delay={80} className="ims-showcase">
                    {children}
                    <p className="ims-showcase__note">Sample data shown for illustration.</p>
                </Reveal>
            </div>
        </section>
    );
}

function ProductShowcase() {
    const [dashboard, tasks, attendance, teams] = SHOWCASES;

    return (
        <>
            <ShowcaseSection
                id={dashboard.id}
                eyebrow={dashboard.eyebrow}
                title={dashboard.title}
                lead={dashboard.lead}
                tone={dashboard.tone}
            >
                <AdminDashboardScreen />
            </ShowcaseSection>

            <ShowcaseSection
                id={tasks.id}
                eyebrow={tasks.eyebrow}
                title={tasks.title}
                lead={tasks.lead}
                tone={tasks.tone}
                split
            >
                <TasksScreen />
            </ShowcaseSection>

            <ShowcaseSection
                id={attendance.id}
                eyebrow={attendance.eyebrow}
                title={attendance.title}
                lead={attendance.lead}
                tone={attendance.tone}
                split
            >
                <AttendanceScreen />
            </ShowcaseSection>

            <ShowcaseSection
                id={teams.id}
                eyebrow={teams.eyebrow}
                title={teams.title}
                lead={teams.lead}
                tone={teams.tone}
            >
                <TeamsScreen />
            </ShowcaseSection>
        </>
    );
}

/* ==========================================================================
   Key features — {component.store-utility-card} grid
   ========================================================================== */

function Features() {
    return (
        <section id="features" className="ims-tile ims-tile--parchment">
            <div className="ims-tile__inner">
                <Reveal>
                    <ShowcaseHead
                        eyebrow="Key features"
                        title="Four things IMS does well."
                        lead="The capabilities teams ask for first — shown exactly as they appear in the product."
                    />
                </Reveal>

                <div className="ims-features">
                    {FEATURES.map((feature, index) => (
                        <Reveal key={feature.title} delay={index * 60}>
                            <article className="ims-feature">
                                <div className="ims-feature__visual">{feature.visual}</div>
                                <h3 className="ims-feature__title">{feature.title}</h3>
                                <p className="ims-feature__copy">{feature.body}</p>
                            </article>
                        </Reveal>
                    ))}
                </div>
            </div>
        </section>
    );
}

/* ==========================================================================
   How it works
   ========================================================================== */

function HowItWorks() {
    return (
        <section id="how-it-works" className="ims-tile ims-tile--light">
            <div className="ims-tile__inner">
                <Reveal>
                    <ShowcaseHead
                        eyebrow="How it works"
                        title="Three steps to a running batch."
                        lead="From first registration to the last score of the cohort."
                    />
                </Reveal>

                <ol className="ims-steps">
                    {STEPS.map((step, index) => (
                        <li key={step.n} className="ims-step">
                            <Reveal delay={index * 60}>
                                <span className="ims-step__num">{step.n}</span>
                                <h3 className="ims-step__title">{step.title}</h3>
                                <p className="ims-step__copy">{step.body}</p>
                            </Reveal>
                        </li>
                    ))}
                </ol>
            </div>
        </section>
    );
}

/* ==========================================================================
   Roles — four cards on a dark tile
   ========================================================================== */

function Roles() {
    return (
        <section id="roles" className="ims-tile ims-tile--dark">
            <div className="ims-tile__inner">
                <Reveal>
                    <ShowcaseHead
                        eyebrow="Roles"
                        title="Four roles. One system."
                        lead="Every role sees exactly what its scope allows — nothing more."
                    />
                </Reveal>

                <div className="ims-roles">
                    {ROLES.map((role, index) => (
                        <Reveal key={role.name} delay={index * 60}>
                            <article className="ims-role">
                                <span className="ims-role__mark" aria-hidden="true">
                                    {role.mark}
                                </span>
                                <h3 className="ims-role__title">{role.name}</h3>
                                <p className="ims-role__copy">{role.tagline}</p>
                            </article>
                        </Reveal>
                    ))}
                </div>
            </div>
        </section>
    );
}

/* ==========================================================================
   Final CTA + waitlist
   ========================================================================== */

type WaitlistPayload = { email: string; role: string };
type FormStatus = "idle" | "loading" | "success" | "error";

const AUDIENCES = ["Organisation or HR team", "Group manager", "Intern", "Other"] as const;

export interface LandingPageProps {
    onJoinWaitlist?: (payload: WaitlistPayload) => void | Promise<void>;
}

function FinalCta({ onJoinWaitlist }: LandingPageProps) {
    const navigate = useNavigate();
    const [email, setEmail] = useState("");
    const [role, setRole] = useState<string>("");
    const [honeypot, setHoneypot] = useState("");
    const [errors, setErrors] = useState<{ email?: string; role?: string }>({});
    const [status, setStatus] = useState<FormStatus>("idle");
    const [message, setMessage] = useState("");

    const contactEmail = import.meta.env.VITE_CONTACT_EMAIL as string | undefined;

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (honeypot) return;

        const nextErrors: { email?: string; role?: string } = {};
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            nextErrors.email = "Enter a valid email address.";
        }
        if (!role) nextErrors.role = "Select the option that describes you.";
        setErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) return;

        setStatus("loading");
        setMessage("");
        const payload: WaitlistPayload = { email: email.trim(), role };

        try {
            if (onJoinWaitlist) {
                await onJoinWaitlist(payload);
            } else {
                const endpoint = `https://portfolio-serverless-six.vercel.app/api/contact`;
                if (!endpoint) {
                    throw new Error("Early access signup is not connected yet.");
                }
                const response = await fetch(endpoint, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        name: "Message from Weborium Labs",
                        email: "weborium.app@gmail.com",
                        message: JSON.stringify(payload),
                    }),
                });
                if (!response.ok) throw new Error("The request failed. Please try again.");
            }
            setStatus("success");
        } catch (error) {
            setStatus("error");
            setMessage(error instanceof Error ? error.message : "Something went wrong. Please try again.");
        }
    };

    return (
        <section id="get-started" className="ims-tile ims-tile--light">
            <div className="ims-tile__inner ims-tile__inner--narrow">
                <Reveal>
                    <ShowcaseHead
                        eyebrow="Early access"
                        title="Be first in when IMS opens."
                        lead="Join the early access list — one email when release 1.0 is ready."
                    />
                </Reveal>

                <Reveal delay={80}>
                    <div className="ims-cta__actions">
                        <button
                            type="button"
                            className="ims-btn ims-btn--primary ims-btn--lg"
                            onClick={() => navigate("/auth/signup")}
                        >
                            Get Started
                        </button>
                    </div>

                    {status === "success" ? (
                        <div className="ims-form" role="status">
                            <div className="ims-form__success">
                                <p className="ims-form__success-title">You are on the list</p>
                                <p className="ims-form__success-copy">
                                    We will write to {email.trim()} when IMS opens.
                                </p>
                            </div>
                        </div>
                    ) : (
                        <form className="ims-form" onSubmit={handleSubmit} noValidate>
                            <p className="ims-form__title">Join early access</p>
                            <p className="ims-form__hint">It takes about ten seconds.</p>

                            <div className="ims-form__row">
                                <label htmlFor="ea-email" className="sr-only">
                                    Email address
                                </label>
                                <input
                                    id="ea-email"
                                    name="email"
                                    type="email"
                                    inputMode="email"
                                    autoComplete="email"
                                    placeholder="Enter email address"
                                    value={email}
                                    onChange={(event) => {
                                        setEmail(event.target.value);
                                        setErrors((current) => ({ ...current, email: undefined }));
                                        if (status === "error") setStatus("idle");
                                    }}
                                    aria-invalid={Boolean(errors.email)}
                                    aria-describedby={errors.email ? "ea-email-error" : undefined}
                                    className={cn("ims-input", errors.email && "ims-input--error")}
                                />

                                <label htmlFor="ea-role" className="sr-only">
                                    I am
                                </label>
                                <select
                                    id="ea-role"
                                    name="role"
                                    value={role}
                                    onChange={(event) => {
                                        setRole(event.target.value);
                                        setErrors((current) => ({ ...current, role: undefined }));
                                    }}
                                    aria-invalid={Boolean(errors.role)}
                                    aria-describedby={errors.role ? "ea-role-error" : undefined}
                                    className={cn(
                                        "ims-input ims-input--select",
                                        errors.role && "ims-input--error",
                                    )}
                                >
                                    <option value="" disabled>
                                        I am joining as
                                    </option>
                                    {AUDIENCES.map((audience) => (
                                        <option key={audience} value={audience}>
                                            {audience}
                                        </option>
                                    ))}
                                </select>

                                <button
                                    type="submit"
                                    className="ims-btn ims-btn--primary"
                                    disabled={status === "loading"}
                                >
                                    {status === "loading" ? "Joining" : "Join early access"}
                                </button>
                            </div>

                            <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                                <label htmlFor="ea-company">Company</label>
                                <input
                                    id="ea-company"
                                    name="company"
                                    tabIndex={-1}
                                    autoComplete="off"
                                    value={honeypot}
                                    onChange={(event) => setHoneypot(event.target.value)}
                                />
                            </div>

                            {errors.email ? (
                                <p id="ea-email-error" className="ims-form__error">
                                    {errors.email}
                                </p>
                            ) : null}
                            {errors.role ? (
                                <p id="ea-role-error" className="ims-form__error">
                                    {errors.role}
                                </p>
                            ) : null}
                            {status === "error" ? (
                                <p role="alert" className="ims-form__error">
                                    {message}{" "}
                                    {contactEmail ? (
                                        <>
                                            You can also write to{" "}
                                            <a href={`mailto:${contactEmail}`} className="ims-nav__link" style={{ color: "var(--ims-primary)", fontSize: 14 }}>
                                                {contactEmail}
                                            </a>
                                            .
                                        </>
                                    ) : null}
                                </p>
                            ) : null}

                            <p className="ims-form__legal">
                                We use your email only to tell you about the IMS launch.
                            </p>
                        </form>
                    )}
                </Reveal>
            </div>
        </section>
    );
}

/* ==========================================================================
   Footer — {component.footer}: parchment, dense links at 2.41 leading
   ========================================================================== */

function Footer() {
    const navigate = useNavigate();
    const [year] = useState(() => new Date().getFullYear());

    return (
        <footer className="ims-footer">
            <div className="ims-footer__inner">
                <div className="ims-footer__brand">
                    <WeboriumMark fill="#1d1d1f" />
                    <p className="ims-footer__tag">IMS — Internship Management System</p>
                </div>

                <nav className="ims-footer__cols" aria-label="Footer">
                    <div>
                        <p className="ims-footer__heading">Product</p>
                        {NAV_LINKS.map((link) => (
                            <button
                                key={link.id}
                                type="button"
                                className="ims-footer__link"
                                onClick={() => scrollToId(link.id)}
                            >
                                {link.label}
                            </button>
                        ))}
                        <button
                            type="button"
                            className="ims-footer__link"
                            onClick={() => scrollToId("roles")}
                        >
                            Roles
                        </button>
                    </div>

                    <div>
                        <p className="ims-footer__heading">Account</p>
                        <button
                            type="button"
                            className="ims-footer__link"
                            onClick={() => navigate("/auth/login")}
                        >
                            Sign In
                        </button>
                        <button
                            type="button"
                            className="ims-footer__link"
                            onClick={() => navigate("/auth/signup")}
                        >
                            Get Started
                        </button>
                        <button
                            type="button"
                            className="ims-footer__link"
                            onClick={() => scrollToId("get-started")}
                        >
                            Early access
                        </button>
                    </div>

                    <div>
                        <p className="ims-footer__heading">Legal</p>
                        <button
                            type="button"
                            className="ims-footer__link"
                            onClick={() => navigate("/terms-and-services")}
                        >
                            Terms &amp; Services
                        </button>
                    </div>
                </nav>

                <div className="ims-footer__legal">
                    <p>© {year} Weborium Labs. All rights reserved.</p>
                    <p>IMS is under development. Features may change before release 1.0.</p>
                </div>
            </div>
        </footer>
    );
}

/* ==========================================================================
   Page
   ========================================================================== */

export default function LandingPage({ onJoinWaitlist }: LandingPageProps) {
    useDocumentTitle(SEO_TITLE);
    useSeo();

    return (
        <div className="ims-landing">
            <a
                href="#main"
                className="ims-skip"
            >
                Skip to content
            </a>

            <Nav />

            <main id="main">
                <Hero />
                <ProductShowcase />
                <Features />
                <HowItWorks />
                <Roles />
                <FinalCta onJoinWaitlist={onJoinWaitlist} />
            </main>

            <Footer />
        </div>
    );
}
