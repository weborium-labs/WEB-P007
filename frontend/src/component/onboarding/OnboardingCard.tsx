import { useEffect, useRef, useState } from 'react';
import { INTERN_NAME, INTERNSHIP_OPTIONS, ONBOARDING_DOCUMENTS } from '../../data/intern-dashboard.data';
import { formatBatchDate, isValidBatchCode, normalizeBatchCode, startsInLabel } from '../../lib/onboarding';
import {
  getApiErrorMessage,
  getApiErrorStatus,
  getInternAccess,
  getMyDocuments,
  joinBatch,
  type DocumentState,
  type DocumentStatus,
  type InternAccess,
} from '../../services/onboarding.service';
import type { DocType } from '../../types/types';
import SectionHeading from '../intern-dashboard/SectionHeading';
import { InfoIcon } from '../intern-dashboard/Icons';
import BatchCodeInput from './BatchCodeInput';
import DocumentUploadGrid from './DocumentUploadGrid';
import StepRow from './StepRow';
import Button from '../Button';
import { ArrowUpRightIcon } from 'lucide-react';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useToast } from '../../context/ToastContext';
import Salutation from '../intern-dashboard/Salutation';
import TopBar from '../intern-dashboard/Topbar';
import { useNavigate } from 'react-router-dom';
import { logout } from '../../services/auth.service';
import { useAuthStore } from '../../store/auth.store';

const STATUS_TEXT: Record<string, string> = {
  ONGOING: 'Ongoing',
  UPCOMING: 'Not started',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
};

type NoticeTone = 'info' | 'warning' | 'muted';

const NOTICE_STYLES: Record<NoticeTone, string> = {
  info: 'border-green-200 dark:border-[#1c4b34] bg-green-50 dark:bg-[#0f2a1e] text-green-800 dark:text-[#6ce9a6]',
  warning: 'border-amber-200 dark:border-[#6b4e14] bg-amber-50 dark:bg-[#33240c] text-amber-800 dark:text-[#f0b457]',
  muted: 'border-grey-50 bg-grey-50/40 text-ink-700',
};

/** What the intern should be told about their batch, based on its access status. */
function getBatchNotice(access: InternAccess): { tone: NoticeTone; text: string } | null {
  if (!access.batch) return null;

  switch (access.accessStatus) {
    case 'UPCOMING':
      return {
        tone: 'warning',
        text: `Your batch has not started yet. ${startsInLabel(access.batch.startDay)} (${formatBatchDate(access.batch.startDay)}). You'll get dashboard access once the batch is active.`,
      };
    case 'ONGOING':
      return {
        tone: 'info',
        text: `Your batch is active until ${formatBatchDate(access.batch.endDay)}.`,
      };
    case 'COMPLETED':
      return {
        tone: 'muted',
        text: `Your batch ended on ${formatBatchDate(access.batch.endDay)}. Dashboard access is no longer available.`,
      };
    case 'ARCHIVED':
      return {
        tone: 'muted',
        text: 'This batch has been archived. Please contact your coordinator.',
      };
    default:
      return null;
  }
}

/** A document counts as done once uploaded and not rejected (rejected needs a replacement). */
const isDocDone = (state?: DocumentState): boolean => state?.uploaded === true && state.status !== 'REJECTED';

/** Joining error copy per backend status; the server message wins when it sends one. */
function getJoinErrorMessage(error: unknown): string {
  const status = getApiErrorStatus(error);

  switch (status) {
    case undefined:
      return getApiErrorMessage(error, 'Network error. Check your connection and try again.');
    case 400:
      return getApiErrorMessage(error, 'This batch is archived or the code is invalid.');
    case 401:
      return 'Your session has expired. Please log in again.';
    case 403:
      return 'Only intern accounts can join a batch.';
    case 404:
      return getApiErrorMessage(error, 'Invalid batch code.');
    default:
      return getApiErrorMessage(error, "Couldn't join the batch. Please try again.");
  }
}

function BatchNotice({ tone, text }: { tone: NoticeTone; text: string }) {
  return (
    <p role="status" className={`max-w-[640px] rounded-xl border px-4 py-3 text-sm ${NOTICE_STYLES[tone]}`}>
      {text}
    </p>
  );
}

export default function OnboardingCard() {
  useDocumentTitle('Intern Onboarding');
  const [rawCode, setRawCode] = useState('');
  const [access, setAccess] = useState<InternAccess | null>(null);
  const [accessLoading, setAccessLoading] = useState(true);
  const [docStates, setDocStates] = useState<Partial<Record<DocType, DocumentState>>>({});
  const [docsLoading, setDocsLoading] = useState(true);
  const [docsError, setDocsError] = useState<string | null>(null);

  const [isJoining, setIsJoining] = useState(false);
  // Visual "bad input" flag for the code field; the message itself is a toast.
  const [codeInvalid, setCodeInvalid] = useState(false);
  // State updates are async — this ref blocks a duplicate join request in the same tick.
  const joinInFlight = useRef(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const clearAuth = useAuthStore((s) => s.clearAuth);

  const code = normalizeBatchCode(rawCode);
  const codeIsValid = isValidBatchCode(code);

  const { addToast } = useToast();

  // Restore an existing assignment (e.g. page refresh, or already joined elsewhere).
  useEffect(() => {
    let cancelled = false;

    getInternAccess()
      .then((data) => {
        if (!cancelled) setAccess(data);
      })
      .catch(() => {
        /* Not assigned yet, or a transient failure — the join form stays available. */
      })
      .finally(() => {
        if (!cancelled) setAccessLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Restore previously uploaded documents (survives refresh / logout / re-login).
  useEffect(() => {
    let cancelled = false;

    getMyDocuments()
      .then((data) => {
        if (!cancelled) setDocStates(data);
      })
      .catch((error) => {
        if (cancelled) return;
        setDocsError(
          getApiErrorStatus(error) === 401
            ? 'Your session has expired. Please log in again.'
            : getApiErrorMessage(error, "Couldn't load your uploaded documents. Please refresh the page."),
        );
      })
      .finally(() => {
        if (!cancelled) setDocsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const batch = access?.batch ?? null;
  const notice = access ? getBatchNotice(access) : null;
  const joined = batch !== null;
  // Documents can only be uploaded while the batch is still relevant.
  const canUpload = joined && access?.accessStatus !== 'ARCHIVED' && access?.accessStatus !== 'COMPLETED';
  const docsComplete = ONBOARDING_DOCUMENTS.every((doc) => isDocDone(docStates[doc.type]));
  const stepsLeft = 2 - Number(joined) - Number(docsComplete);
  // Never show step counts or step rows while the server state is still loading.
  const onboardingLoading = accessLoading || docsLoading;

  const handleCodeChange = (value: string) => {
    setRawCode(value);
    if (codeInvalid) setCodeInvalid(false);
  };

  const handleJoin = async () => {
    if (joinInFlight.current || isJoining) return;

    if (!codeIsValid) {
      setCodeInvalid(true);
      addToast('Enter a valid batch code, e.g. IISPPR-73C5CDD7.', 'warning', undefined, 'Invalid batch code');
      return;
    }

    joinInFlight.current = true;
    setIsJoining(true);
    setCodeInvalid(false);

    try {
      await joinBatch(code);
      // Joining only returns the user; the access endpoint carries batch name, dates and status.
      try {
        const nextAccess = await getInternAccess();
        setAccess(nextAccess);
        addToast(
          nextAccess.batch ? `You've joined ${nextAccess.batch.name}.` : 'You joined the batch.',
          'success',
          undefined,
          'Batch joined',
        );
      } catch {
        addToast(
          'You joined the batch, but its details could not be loaded. Please refresh the page.',
          'error',
          5000,
          'Details unavailable',
        );
      }
    } catch (error) {
      if (getApiErrorStatus(error) === 409) {
        // Already in a batch — show that batch instead of an error.
        try {
          setAccess(await getInternAccess());
          return;
        } catch {
          addToast('You already belong to a batch. Please refresh the page.', 'error', 5000, 'Already in a batch');
          return;
        }
      }
      addToast(getJoinErrorMessage(error), 'error', 5000, 'Join failed');
    } finally {
      joinInFlight.current = false;
      setIsJoining(false);
    }
  };

  const handleUploaded = (type: DocType, status: DocumentStatus) =>
    setDocStates((prev) => ({ ...prev, [type]: { uploaded: true, status } }));

  const joinedSubtitle = batch
    ? [STATUS_TEXT[access?.accessStatus ?? ''], `${formatBatchDate(batch.startDay)} – ${formatBatchDate(batch.endDay)}`]
      .filter(Boolean)
      .join(' · ')
    : undefined;


  const navigate = useNavigate()

  const handleViewProfile = () => {
    navigate('/profile');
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

    navigate('/auth/login', { replace: true });
  };

  return (
    <div>
      <header className="mx-4 mt-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-4 md:mx-10 md:ml-[50px]">
        <Salutation name={INTERN_NAME} />
        <TopBar
          options={INTERNSHIP_OPTIONS}
          userInitials="IN"
          status="Active"
          onViewProfile={handleViewProfile}
          onLogout={handleLogout}
        />
      </header>
      <section
        aria-labelledby="onboarding-heading"
        className="md:m-10 md:ml-[50px] m-4 flex flex-col gap-8 rounded-3xl border border-grey-50 bg-surface p-[30px] shadow-[0.2px_0.2px_12px_0_rgba(0,0,0,0.02)]"
      >
        <SectionHeading
          id="onboarding-heading"
          title="Complete your onboarding"
          subtitle={
            onboardingLoading
              ? 'Loading your onboarding status…'
              : stepsLeft === 0
                ? 'All steps complete.'
                : `You are just ${stepsLeft} step${stepsLeft === 1 ? '' : 's'} away from onboarding.`
          }
        />

        <ol className="flex flex-col">
          <StepRow state="done" title="Account created" />
          {accessLoading ? (
            <StepRow state="pending" title="Your batch">
              <p role="status" className="text-sm leading-5 text-ink-400">
                Checking your batch status…
              </p>
            </StepRow>
          ) : batch ? (
            <StepRow state="done" title={`Joined ${batch.name}`} subtitle={joinedSubtitle}>
              <p className="text-sm leading-5 text-ink-700">You're already in a batch.</p>
              {notice && <BatchNotice tone={notice.tone} text={notice.text} />}
            </StepRow>
          ) : (
            <StepRow
              state="active"
              title="Join your batch"
              subtitle={
                <span className="inline-flex items-center gap-2">
                  Enter the batch code shared by your coordinator.
                  <span title="Ask your coordinator or HR for the batch code." className="text-ink-700">
                    <InfoIcon aria-label="Batch code help" role="img" />
                  </span>
                </span>
              }
            >
              <div className="flex max-w-[380px] flex-col gap-3 md:max-w-[640px]">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:gap-4">
                  <div className="min-w-0 md:flex-1">
                    <BatchCodeInput
                      value={rawCode}
                      onChange={handleCodeChange}
                      onSubmit={() => void handleJoin()}
                      disabled={isJoining}
                      invalid={codeInvalid}
                    />
                  </div>
                  <Button
                    className="md:h-14 md:w-auto md:shrink-0 md:px-8"
                    onClick={() => void handleJoin()}
                    loading={isJoining}
                    loadingLabel="Joining..."
                    endIcon={<ArrowUpRightIcon />}
                  >
                    Join Batch
                  </Button>
                </div>
              </div>
            </StepRow>
          )}

          <StepRow
            state={onboardingLoading ? 'pending' : docsComplete ? 'done' : canUpload ? 'active' : 'pending'}
            title={onboardingLoading ? 'Documents' : docsComplete ? 'Documents uploaded' : 'Upload 4 documents below'}
            isLast
          >
            {docsLoading ? (
              <p role="status" className="text-sm leading-5 text-ink-400">
                Loading your documents…
              </p>
            ) : (
              <>
                {docsError && (
                  <p role="alert" className="text-sm leading-5 text-red-600 dark:text-[#ff9ca0]">
                    {docsError}
                  </p>
                )}
                <DocumentUploadGrid
                  documents={ONBOARDING_DOCUMENTS}
                  disabled={!canUpload}
                  states={docStates}
                  onUploaded={handleUploaded}
                />
              </>
            )}
          </StepRow>
        </ol>
      </section>
    </div>
  );
}