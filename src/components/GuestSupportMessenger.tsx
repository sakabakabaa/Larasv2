import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileText,
  HelpCircle,
  KeyRound,
  Loader2,
  LogIn,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { openLegalNotice } from './LegalNoticePage';
import {
  api,
  generateRequestId,
  unwrapResult,
  type GuestMessage,
  type GuestSession,
} from '../data/api';
import {
  GUEST_SUPPORT_TOPICS,
  type GuestSupportTopicDef,
  type GuestSupportTopicId,
} from '../shared/guestVerification';
import { LarasLogo } from './LarasLogo';
import { AnimatedPopover, ErrorShake } from './motion';
import { computeRetryDelayMs, formatRetryAfter, getErrorCopy } from './states';

type VerificationStep = 'nim' | 'verify_name' | 'chat';

interface ChallengeState {
  nim: string;
  maskedName: string;
  challengeToken: string;
  maxAttempts: number;
}

interface VerifiedIdentityState {
  nim: string;
  displayName: string;
  verificationToken: string;
}

const SESSION_STORAGE_KEY = 'laras-guest-support';
const PROMPT_DISMISSED_KEY = 'laras-login-help-prompt-dismissed';

function newestGuestMessages(messages: GuestMessage[]) {
  return [...messages]
    .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
    .slice(-100);
}

function shortTicketRef(ref: string): string {
  const cleaned = ref.replace(/^gs-/, '');
  return cleaned.length > 8 ? cleaned.slice(0, 8).toUpperCase() : cleaned.toUpperCase();
}

function renderTopicIcon(id: GuestSupportTopicId) {
  switch (id) {
    case 'forgot_password':
      return <KeyRound className="w-4 h-4" aria-hidden="true" />;
    case 'login_issue':
      return <LogIn className="w-4 h-4" aria-hidden="true" />;
    case 'course_access':
      return <BookOpen className="w-4 h-4" aria-hidden="true" />;
    case 'other':
      return <HelpCircle className="w-4 h-4" aria-hidden="true" />;
  }
}

export const GuestSupportMessenger: React.FC = () => {
  const { t, locale, formatTime } = useI18n();

  const [supportOpen, setSupportOpen] = useState(false);
  const [helpPromptDismissed, setHelpPromptDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(PROMPT_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [helpPromptVisible, setHelpPromptVisible] = useState(false);

  // Two-step verification state (challenge + verification tokens stay strictly in memory)
  const [step, setStep] = useState<VerificationStep>('nim');
  const [nimInput, setNimInput] = useState('');
  const [checkingNim, setCheckingNim] = useState(false);
  const [nimNotFound, setNimNotFound] = useState(false);
  const [nimError, setNimError] = useState<unknown | null>(null);
  const [nimCooldownMs, setNimCooldownMs] = useState(0);

  const [challenge, setChallenge] = useState<ChallengeState | null>(null);
  const [fullNameInput, setFullNameInput] = useState('');
  const [verifyingName, setVerifyingName] = useState(false);
  const [nameMismatch, setNameMismatch] = useState<{ remainingAttempts: number } | null>(null);
  const [nameLocked, setNameLocked] = useState(false);
  const [nameError, setNameError] = useState<unknown | null>(null);
  const [nameShakeKey, setNameShakeKey] = useState(0);

  const [verifiedIdentity, setVerifiedIdentity] = useState<VerifiedIdentityState | null>(null);
  const [selectedTopicId, setSelectedTopicId] = useState<GuestSupportTopicId | null>(null);

  // Active ticket chat state
  const [guestSession, setGuestSession] = useState<GuestSession | null>(null);
  const [guestInput, setGuestInput] = useState('');
  const [guestMessages, setGuestMessages] = useState<GuestMessage[]>([]);
  const [guestUnread, setGuestUnread] = useState(0);
  const [guestStatus, setGuestStatus] = useState('open');
  const [guestNotice, setGuestNotice] = useState('');
  const [guestError, setGuestError] = useState<unknown | null>(null);
  const [guestSending, setGuestSending] = useState(false);
  const [guestCooldownMs, setGuestCooldownMs] = useState(0);
  const [guestPollFailures, setGuestPollFailures] = useState(0);
  const [guestPollCountdownMs, setGuestPollCountdownMs] = useState(0);
  const [guestPollTrigger, setGuestPollTrigger] = useState(0);

  const nimInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const guestEndRef = useRef<HTMLDivElement | null>(null);
  const guestMessagesRef = useRef(guestMessages);
  const leaseOwner = useRef(`${Date.now()}-${Math.random()}`);
  const closedSince = useRef<number | null>(null);

  const selectedTopic: GuestSupportTopicDef | null =
    GUEST_SUPPORT_TOPICS.find((topic) => topic.id === selectedTopicId) ?? null;

  const formatGuestTimestamp = (raw: string): string => {
    const parsed = Date.parse(raw);
    if (Number.isNaN(parsed)) return raw;
    return formatTime(parsed);
  };

  useEffect(() => {
    guestMessagesRef.current = guestMessages;
  }, [guestMessages]);

  // Restore an existing active guest conversation directly to Stage 3 on reload
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return;
      const session = JSON.parse(raw) as GuestSession;
      if (!session.ref || !session.token) return;
      setGuestSession(session);
      setStep('chat');
      const messages = JSON.parse(
        sessionStorage.getItem(`laras-guest-support-messages:${session.ref}`) || '[]'
      ) as GuestMessage[];
      setGuestMessages(messages.filter((message) => message.sender === 'guest').slice(-100));
    } catch {
      /* storage may be unavailable or malformed */
    }
  }, []);

  useEffect(() => {
    closedSince.current = supportOpen ? null : (closedSince.current ?? Date.now());
  }, [supportOpen]);

  // Close with Escape
  useEffect(() => {
    if (!supportOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSupportOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [supportOpen]);

  // Focus appropriate input on step transitions when messenger is open
  useEffect(() => {
    if (!supportOpen) return;
    const timer = window.setTimeout(() => {
      if (step === 'nim') {
        nimInputRef.current?.focus();
      } else if (step === 'verify_name') {
        nameInputRef.current?.focus();
      } else if (step === 'chat' && guestStatus !== 'resolved') {
        composerRef.current?.focus();
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [supportOpen, step, guestStatus]);

  // Delayed welcome bubble when closed
  useEffect(() => {
    if (supportOpen || helpPromptDismissed || guestUnread > 0) {
      setHelpPromptVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setHelpPromptVisible(true);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [supportOpen, helpPromptDismissed, guestUnread]);

  const dismissHelpPrompt = () => {
    setHelpPromptDismissed(true);
    setHelpPromptVisible(false);
    try {
      sessionStorage.setItem(PROMPT_DISMISSED_KEY, '1');
    } catch {
      /* storage may be unavailable */
    }
  };

  useEffect(() => {
    if (supportOpen && step === 'chat') {
      guestEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [supportOpen, step, guestMessages.length]);

  useEffect(() => {
    if (guestPollCountdownMs <= 0) return;
    const id = window.setInterval(() => {
      setGuestPollCountdownMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [guestPollCountdownMs]);

  useEffect(() => {
    if (guestCooldownMs <= 0) return;
    const id = window.setInterval(() => {
      setGuestCooldownMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [guestCooldownMs]);

  useEffect(() => {
    if (nimCooldownMs <= 0) return;
    const id = window.setInterval(() => {
      setNimCooldownMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [nimCooldownMs]);

  // Poll for staff replies on active ticket sessions
  useEffect(() => {
    if (!guestSession || guestStatus === 'resolved') return;
    let stopped = false;
    let failures = 0;
    let timer = 0;
    const run = async () => {
      if (stopped) return;
      const isOpen = supportOpen;
      if (
        !isOpen &&
        closedSince.current !== null &&
        Date.now() - closedSince.current >= 30 * 60_000
      ) {
        return;
      }
      if (document.visibilityState !== 'visible') {
        timer = window.setTimeout(run, isOpen ? 10_000 : 60_000);
        return;
      }
      try {
        const key = `laras-guest-support-lease:${guestSession.ref}`;
        const lease = JSON.parse(localStorage.getItem(key) || 'null') as {
          owner?: string;
          expiresAt?: number;
        } | null;
        if (lease?.owner !== leaseOwner.current && (lease?.expiresAt ?? 0) > Date.now()) {
          timer = window.setTimeout(run, 60_000);
          return;
        }
        localStorage.setItem(
          key,
          JSON.stringify({ owner: leaseOwner.current, expiresAt: Date.now() + 90_000 })
        );
      } catch {
        /* storage can be blocked */
      }

      let retryAfterFromErr: number | undefined;
      try {
        const data = unwrapResult(
          await api.support.guestPoll(guestSession.ref, guestSession.token)
        );
        const known = new Set(guestMessagesRef.current.map((message) => message.id));
        const incoming = data.messages.filter((message) => !known.has(message.id));
        setGuestMessages((previous) => newestGuestMessages([...previous, ...data.messages]));
        if (!isOpen && incoming.length) setGuestUnread((count) => count + incoming.length);
        if (isOpen) setGuestUnread(0);
        setGuestStatus(data.status);
        failures = 0;
        setGuestPollFailures(0);
        setGuestPollCountdownMs(0);
      } catch (err) {
        failures += 1;
        const copy = getErrorCopy(err, t('auth.support.pollContext'), t);
        retryAfterFromErr = copy.retryAfterMs;
        setGuestPollFailures(failures);
      }
      if (guestStatus === 'resolved') return;
      const base = isOpen ? 10_000 : 60_000;
      const nextDelay =
        failures > 0
          ? computeRetryDelayMs(failures - 1, retryAfterFromErr, base, 300_000)
          : base;
      if (failures > 0) {
        setGuestPollCountdownMs(nextDelay);
      }
      timer = window.setTimeout(run, nextDelay);
    };
    timer = window.setTimeout(run, guestPollTrigger > 0 ? 100 : supportOpen ? 8_000 : 60_000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [guestSession, supportOpen, guestStatus, guestPollTrigger, t]);

  const resetToNimGate = (clearStoredSession = false) => {
    if (clearStoredSession && guestSession) {
      try {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
        sessionStorage.removeItem(`laras-guest-support-messages:${guestSession.ref}`);
      } catch {
        /* storage may be unavailable */
      }
      setGuestSession(null);
      setGuestMessages([]);
      setGuestStatus('open');
      setGuestNotice('');
      setGuestError(null);
      setGuestPollFailures(0);
      setGuestPollCountdownMs(0);
      setGuestUnread(0);
    }
    setChallenge(null);
    setVerifiedIdentity(null);
    setFullNameInput('');
    setNameMismatch(null);
    setNameLocked(false);
    setNameError(null);
    setNimNotFound(false);
    setNimError(null);
    setSelectedTopicId(null);
    setGuestInput('');
    setStep('nim');
  };

  // Stage 1: Check NIM against student roster
  const handleCheckNim = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = nimInput.trim();
    if (!trimmed || checkingNim || nimCooldownMs > 0) return;

    setCheckingNim(true);
    setNimNotFound(false);
    setNimError(null);
    try {
      const result = unwrapResult(
        await api.support.guestCheckNim(trimmed, generateRequestId())
      );
      if (!result.found) {
        setNimNotFound(true);
        return;
      }
      setChallenge({
        nim: trimmed,
        maskedName: result.maskedName,
        challengeToken: result.challengeToken,
        maxAttempts: result.maxAttempts,
      });
      setFullNameInput('');
      setNameMismatch(null);
      setNameLocked(false);
      setNameError(null);
      setStep('verify_name');
    } catch (err) {
      setNimError(err);
      const copy = getErrorCopy(err, t('auth.support.nimContext'), t);
      if (copy.kind === 'rate_limited') {
        setNimCooldownMs(copy.retryAfterMs ?? 15_000);
      }
    } finally {
      setCheckingNim(false);
    }
  };

  // Stage 2: Verify guest's full name against redacted name challenge
  const handleVerifyName = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!challenge || !fullNameInput.trim() || verifyingName || nameLocked) return;

    setVerifyingName(true);
    setNameError(null);
    setNameMismatch(null);
    try {
      const result = unwrapResult(
        await api.support.guestVerifyName(
          challenge.challengeToken,
          fullNameInput,
          generateRequestId()
        )
      );
      if (!result.verified) {
        setNameMismatch({ remainingAttempts: result.remainingAttempts });
        setNameShakeKey((prev) => prev + 1);
        if (result.remainingAttempts <= 0) {
          setNameLocked(true);
        }
        return;
      }
      setVerifiedIdentity({
        nim: result.nim || challenge.nim,
        displayName: result.displayName,
        verificationToken: result.verificationToken,
      });
      setChallenge(null);
      setFullNameInput('');
      setNameMismatch(null);
      setNameLocked(false);
      setGuestError(null);
      setStep('chat');
    } catch (err) {
      setNameError(err);
      setNameShakeKey((prev) => prev + 1);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 0;
      if (status === 400 || status === 429) {
        setNameLocked(true);
      }
    } finally {
      setVerifyingName(false);
    }
  };

  // Stage 3: Topic shortcut selection
  const handleSelectTopic = (topic: GuestSupportTopicDef) => {
    const starter = t(topic.starterPromptKey);
    const knownStarters = new Set(GUEST_SUPPORT_TOPICS.map((item) => t(item.starterPromptKey)));
    setSelectedTopicId(topic.id);
    setGuestInput((prev) => {
      const clean = prev.trim();
      if (!clean || knownStarters.has(prev) || knownStarters.has(clean)) {
        return starter;
      }
      return prev;
    });
    window.setTimeout(() => {
      composerRef.current?.focus();
      const length = composerRef.current?.value.length ?? 0;
      composerRef.current?.setSelectionRange(length, length);
    }, 40);
  };

  // Stage 3: Start ticket (requires verifiedIdentity) or send follow-up message
  const handleSendGuestMessage = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (step !== 'chat') return;
    const text = guestInput.trim();
    if (!text || guestSending || guestCooldownMs > 0 || guestStatus === 'resolved') return;
    if (!guestSession && !verifiedIdentity) {
      resetToNimGate(false);
      return;
    }

    setGuestSending(true);
    setGuestError(null);
    setGuestNotice('');
    try {
      if (!guestSession && verifiedIdentity) {
        const topicSubject = selectedTopic
          ? locale === 'en'
            ? selectedTopic.subjectEn
            : selectedTopic.subjectId
          : undefined;
        const started = unwrapResult(
          await api.support.guestStart(verifiedIdentity.nim, text, generateRequestId(), {
            verificationToken: verifiedIdentity.verificationToken,
            category: selectedTopic?.category ?? 'akun',
            subject: topicSubject,
          })
        );
        const enrichedSession: GuestSession = {
          ...started,
          nim: verifiedIdentity.nim,
          displayName: verifiedIdentity.displayName,
          topicLabel: selectedTopic ? t(selectedTopic.labelKey) : undefined,
        };
        setGuestSession(enrichedSession);
        try {
          sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(enrichedSession));
        } catch {
          /* storage may be unavailable */
        }
        const own: GuestMessage = {
          id: `local-${Date.now()}`,
          sender: 'guest',
          senderName: t('common.you'),
          body: text,
          createdAt: new Date().toISOString(),
        };
        setGuestMessages([own]);
        try {
          sessionStorage.setItem(
            `laras-guest-support-messages:${enrichedSession.ref}`,
            JSON.stringify([own])
          );
        } catch {
          /* storage may be unavailable */
        }
        setGuestInput('');
        setGuestNotice(t('auth.support.messageReceivedNotice'));
        return;
      }

      if (!guestSession) return;
      const data = unwrapResult(
        await api.support.guestMessage(
          { ref: guestSession.ref, token: guestSession.token },
          text,
          generateRequestId()
        )
      );
      const own: GuestMessage = {
        ...data.message,
        sender: 'guest',
        senderName: t('common.you'),
      };
      setGuestMessages((prev) => {
        const next = newestGuestMessages([...prev, own]);
        try {
          sessionStorage.setItem(
            `laras-guest-support-messages:${guestSession.ref}`,
            JSON.stringify(next.filter((message) => message.sender === 'guest'))
          );
        } catch {
          /* storage may be unavailable */
        }
        return next;
      });
      setGuestInput('');
      setGuestNotice(data.statusNotice);
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 0;
      if (status === 403 && !guestSession) {
        // Verification token expired; return to NIM gate cleanly
        setNimError(err);
        resetToNimGate(false);
        return;
      }
      setGuestError(err);
      const copy = getErrorCopy(err, t('auth.support.messageContext'), t);
      if (copy.kind === 'rate_limited') {
        setGuestCooldownMs(copy.retryAfterMs ?? 5000);
      }
    } finally {
      setGuestSending(false);
    }
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSendGuestMessage();
    }
  };

  const headerSubtitle =
    step === 'chat'
      ? guestSession
        ? t('auth.support.subtitleActive')
        : t('auth.support.subtitleTopics')
      : t('auth.support.subtitleVerify');

  const headerMetaText =
    step === 'nim'
      ? t('auth.support.stepNim')
      : step === 'verify_name'
      ? t('auth.support.stepName')
      : guestSession
      ? `${t('auth.support.stepActiveRef', { ref: shortTicketRef(guestSession.ref) })} · ${
          guestStatus === 'resolved'
            ? t('auth.support.statusResolved')
            : t('auth.support.statusOpen')
        }`
      : t('auth.support.stepVerified', {
          nim: verifiedIdentity?.nim ?? '',
        });

  const activeNimLabel = verifiedIdentity?.nim || guestSession?.nim || '';
  const activeNameLabel = verifiedIdentity?.displayName || guestSession?.displayName || '';

  return (
    <>
      {/* =========================================
          INTERCOM-STYLE FLOATING BOTTOM-RIGHT LAUNCHER
          ========================================= */}
      <div
        data-map-keep
        className={`fixed bottom-5 right-5 sm:bottom-6 sm:right-6 z-40 items-center gap-3 ${
          supportOpen ? 'hidden sm:flex' : 'flex'
        }`}
      >
        {/* Delayed, dismissible incoming prompt bubble when minimized */}
        {!supportOpen && (
          <div
            aria-hidden={!helpPromptVisible}
            className={`transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] origin-bottom-right ${
              helpPromptVisible
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
                : 'opacity-0 translate-y-1.5 scale-95 pointer-events-none'
            }`}
          >
            <div className="relative flex items-center gap-2 pl-3.5 pr-2 py-2.5 rounded-2xl rounded-br-sm bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-subtle)] shadow-[0_14px_34px_rgba(20,24,31,0.14)] max-w-[256px]">
              <button
                type="button"
                tabIndex={helpPromptVisible ? 0 : -1}
                onClick={() => {
                  dismissHelpPrompt();
                  setSupportOpen(true);
                  setGuestUnread(0);
                }}
                className="text-left text-[13px] font-medium leading-snug text-[var(--text-ink)] hover:text-[var(--brand-text)] transition-colors rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                {t('auth.support.promptBubble')}
              </button>
              <button
                type="button"
                tabIndex={helpPromptVisible ? 0 : -1}
                onClick={(event) => {
                  event.stopPropagation();
                  dismissHelpPrompt();
                }}
                aria-label={t('auth.support.dismissPromptAria')}
                className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Intercom-style Floating Action Button */}
        <button
          type="button"
          onClick={() => {
            dismissHelpPrompt();
            setSupportOpen((prev) => {
              const next = !prev;
              if (next) setGuestUnread(0);
              return next;
            });
          }}
          aria-label={
            supportOpen
              ? t('auth.support.closeAria')
              : guestUnread > 0
              ? t('auth.support.openUnreadAria', { count: guestUnread })
              : t('auth.support.openAria')
          }
          aria-expanded={supportOpen}
          aria-haspopup="dialog"
          title={
            supportOpen
              ? t('auth.support.closeAria')
              : guestUnread > 0
              ? t('auth.support.openUnreadAria', { count: guestUnread })
              : t('auth.support.openAria')
          }
          className="relative inline-flex items-center justify-center w-[56px] h-[56px] rounded-full btn-brand shadow-[0_14px_34px_rgba(179,38,30,0.34)] hover:shadow-[0_18px_42px_rgba(179,38,30,0.42)] hover:-translate-y-0.5 active:scale-95 transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
        >
          {supportOpen ? (
            <X className="w-5 h-5" aria-hidden="true" />
          ) : (
            <MessageCircle className="w-5 h-5" aria-hidden="true" />
          )}
          {!supportOpen && guestUnread > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--bg-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)] shadow-xs font-mono-tabular text-[11px] font-bold leading-none inline-flex items-center justify-center"
            >
              {guestUnread > 99 ? '99+' : guestUnread}
            </span>
          )}
        </button>
      </div>

      {/* =========================================
          INTERCOM-STYLE MESSENGER PANEL
          ========================================= */}
      <AnimatedPopover
        open={supportOpen}
        placement="top-right"
        role="dialog"
        ariaLabel={t('auth.support.dialogAria')}
        className="fixed bottom-3 right-3 left-3 sm:left-auto sm:bottom-[92px] sm:right-6 z-50 sm:w-[396px] h-[580px] max-h-[calc(100vh-1.5rem)] sm:max-h-[calc(100vh-7.5rem)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[22px] shadow-[0_24px_64px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden"
      >
        {/* Branded Intercom Header Hero */}
        <div className="relative px-5 pt-4 pb-5 bg-gradient-to-br from-[var(--brand-action)] via-[var(--brand-action)] to-[var(--brand-action-hover)] text-[var(--on-brand)] shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0 shadow-xs">
                <LarasLogo variant="icon" size="sm" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold tracking-[-0.015em] leading-snug truncate">
                  {t('auth.support.title')}
                </h2>
                <p className="text-[12px] text-white/85 leading-snug truncate">
                  {headerSubtitle}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSupportOpen(false)}
              aria-label={t('auth.support.closeAria')}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Unboxed step / ticket metadata line */}
          <div className="mt-3.5 pt-2.5 border-t border-white/15 flex items-center justify-between gap-2 text-[11px] font-medium text-white/90">
            <span className="font-mono-tabular truncate">{headerMetaText}</span>
            {step !== 'chat' && (
              <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                <span
                  className={`h-1.5 rounded-full transition-all ${
                    step === 'nim' ? 'w-5 bg-white' : 'w-2 bg-white/60'
                  }`}
                />
                <span
                  className={`h-1.5 rounded-full transition-all ${
                    step === 'verify_name' ? 'w-5 bg-white' : 'w-2 bg-white/35'
                  }`}
                />
              </div>
            )}
          </div>
        </div>

        {/* =========================================
            STAGE 1: NIM VERIFICATION GATE (COMPOSER BLOCKED)
            ========================================= */}
        {step === 'nim' && (
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
            <form
              onSubmit={handleCheckNim}
              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-[14px] font-semibold text-[var(--text-ink)] tracking-tight">
                    {t('auth.support.nimGateTitle')}
                  </h3>
                  <p className="text-[12px] text-[var(--text-ink-2)] leading-relaxed">
                    {t('auth.support.nimGateDesc')}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="guest-support-nim"
                  className="block text-[11.5px] font-semibold text-[var(--text-ink-2)]"
                >
                  {t('auth.support.nimLabel')}
                </label>
                <div className="relative flex items-center">
                  <input
                    ref={nimInputRef}
                    id="guest-support-nim"
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    value={nimInput}
                    onChange={(event) => {
                      setNimInput(event.target.value);
                      if (nimNotFound) setNimNotFound(false);
                      if (nimError) setNimError(null);
                    }}
                    placeholder={t('auth.support.nimPlaceholder')}
                    aria-label={t('auth.support.nimAria')}
                    className="w-full h-11 px-3.5 pr-9 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[14px] font-mono-tabular text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:bg-[var(--bg-surface)] focus:border-[var(--brand-action)] focus:ring-2 focus:ring-[var(--brand-action)]/25 transition-colors"
                  />
                  {nimInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setNimInput('');
                        setNimNotFound(false);
                        setNimError(null);
                        nimInputRef.current?.focus();
                      }}
                      aria-label={t('auth.support.clearNimAria')}
                      className="absolute right-2.5 w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={!nimInput.trim() || checkingNim || nimCooldownMs > 0}
                className="w-full h-10 px-4 rounded-xl btn-brand disabled:opacity-45 text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
              >
                {checkingNim ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>{t('auth.support.checkingNimBtn')}</span>
                  </>
                ) : nimCooldownMs > 0 ? (
                  <span className="font-mono-tabular">
                    {formatRetryAfter(nimCooldownMs, t)}
                  </span>
                ) : (
                  <>
                    <span>{t('auth.support.checkNimBtn')}</span>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>

              <p className="text-[11px] text-[var(--text-ink-3)] leading-relaxed pt-0.5">
                {locale === 'id' ? (
                  <>
                    Obrolan bantuan ini menyimpan sesi sementara di peramban (sessionStorage) dan mencatat tiket untuk pemulihan akun. Lihat{' '}
                    <a
                      href="/privacy"
                      onClick={(e) => {
                        e.preventDefault();
                        openLegalNotice('privacy');
                      }}
                      className="underline hover:text-[var(--text-ink)]"
                    >
                      Pemberitahuan Privasi
                    </a>{' '}
                    &amp;{' '}
                    <a
                      href="/cookies"
                      onClick={(e) => {
                        e.preventDefault();
                        openLegalNotice('cookies');
                      }}
                      className="underline hover:text-[var(--text-ink)]"
                    >
                      Cookie
                    </a>
                    .
                  </>
                ) : (
                  <>
                    This help chat uses temporary browser storage (sessionStorage) and logs your ticket for login recovery. See our{' '}
                    <a
                      href="/privacy"
                      onClick={(e) => {
                        e.preventDefault();
                        openLegalNotice('privacy');
                      }}
                      className="underline hover:text-[var(--text-ink)]"
                    >
                      Privacy Notice
                    </a>{' '}
                    &amp;{' '}
                    <a
                      href="/cookies"
                      onClick={(e) => {
                        e.preventDefault();
                        openLegalNotice('cookies');
                      }}
                      className="underline hover:text-[var(--text-ink)]"
                    >
                      Cookies
                    </a>
                    .
                  </>
                )}
              </p>
            </form>

            {/* Blocked state when NIM is not found in student roster */}
            {nimNotFound && (
              <div
                role="alert"
                aria-live="assertive"
                className="bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 rounded-2xl p-3.5 space-y-2 text-[12px]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle
                    className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-[var(--text-ink)]">
                      {t('auth.support.nimNotFoundTitle')}
                    </p>
                    <p className="text-[var(--text-ink-2)] leading-relaxed">
                      {t('auth.support.nimNotFoundDesc')}
                    </p>
                  </div>
                </div>
                <ul className="pl-6 space-y-1 text-[11.5px] text-[var(--text-ink-2)] list-disc">
                  <li>{t('auth.support.nimNotFoundTip1')}</li>
                  <li>{t('auth.support.nimNotFoundTip2')}</li>
                </ul>
              </div>
            )}

            {/* Server or rate-limit error on NIM check */}
            {Boolean(nimError || nimCooldownMs > 0) && (() => {
              const errCopy = getErrorCopy(nimError, t('auth.support.nimContext'), t);
              return (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 rounded-2xl p-3 text-[12px] flex items-start gap-2"
                >
                  <AlertCircle
                    className="w-4 h-4 text-[var(--semantic-danger)] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--semantic-danger)]">{errCopy.title}</p>
                    <p className="text-[var(--text-ink-2)] mt-0.5 leading-relaxed">
                      {nimCooldownMs > 0
                        ? t('auth.support.rateLimitHint', {
                            duration: formatRetryAfter(nimCooldownMs, t),
                          })
                        : errCopy.description}
                    </p>
                  </div>
                </div>
              );
            })()}

            <p className="px-1 text-[11.5px] text-[var(--text-ink-3)] leading-relaxed text-center">
              {t('auth.support.nimPrivacyNote')}
            </p>
          </div>
        )}

        {/* =========================================
            STAGE 2: REDACTED NAME CHALLENGE (COMPOSER BLOCKED)
            ========================================= */}
        {step === 'verify_name' && challenge && (
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] space-y-4">
              {/* Top row: checked NIM + back action */}
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
                <span className="text-[12px] font-mono-tabular font-semibold text-[var(--text-ink)]">
                  NIM {challenge.nim}
                </span>
                <button
                  type="button"
                  onClick={() => resetToNimGate(false)}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--brand-text)] hover:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('auth.support.changeNim')}</span>
                </button>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                  <UserCheck className="w-4.5 h-4.5" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-[14px] font-semibold text-[var(--text-ink)] tracking-tight">
                    {t('auth.support.nameGateTitle')}
                  </h3>
                  <p className="text-[12px] text-[var(--text-ink-2)] leading-relaxed">
                    {t('auth.support.nameGateDesc')}
                  </p>
                </div>
              </div>

              {/* Redacted name hint card */}
              <div className="rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] px-3.5 py-3 space-y-1">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-ink-3)]">
                  {t('auth.support.maskedNameLabel')}
                </p>
                <p
                  data-testid="guest-masked-name"
                  className="text-[17px] font-mono-tabular font-semibold tracking-[0.08em] text-[var(--text-ink)] break-words"
                >
                  {challenge.maskedName}
                </p>
              </div>

              <form onSubmit={handleVerifyName} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label
                    htmlFor="guest-support-name"
                    className="block text-[11.5px] font-semibold text-[var(--text-ink-2)]"
                  >
                    {t('auth.support.fullNameLabel')}
                  </label>
                  <input
                    ref={nameInputRef}
                    id="guest-support-name"
                    type="text"
                    autoComplete="off"
                    disabled={nameLocked}
                    value={fullNameInput}
                    onChange={(event) => {
                      setFullNameInput(event.target.value);
                      if (nameMismatch) setNameMismatch(null);
                      if (nameError) setNameError(null);
                    }}
                    placeholder={t('auth.support.fullNamePlaceholder')}
                    className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:bg-[var(--bg-surface)] focus:border-[var(--brand-action)] focus:ring-2 focus:ring-[var(--brand-action)]/25 disabled:opacity-55 transition-colors"
                  />
                  <p className="text-[11px] text-[var(--text-ink-3)]">
                    {t('auth.support.fullNameHint')}
                  </p>
                </div>

                {!nameLocked ? (
                  <button
                    type="submit"
                    disabled={!fullNameInput.trim() || verifyingName}
                    className="w-full h-10 px-4 rounded-xl btn-brand disabled:opacity-45 text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                  >
                    {verifyingName ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>{t('auth.support.verifyingNameBtn')}</span>
                      </>
                    ) : (
                      <>
                        <span>{t('auth.support.verifyNameBtn')}</span>
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => resetToNimGate(false)}
                    className="w-full h-10 px-4 rounded-xl bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] text-[var(--text-ink)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>{t('auth.support.restartCheckNim')}</span>
                  </button>
                )}
              </form>
            </div>

            {/* Name mismatch or expiry alert */}
            {(nameMismatch || Boolean(nameError)) && (
              <ErrorShake triggerKey={nameShakeKey}>
                <div
                  role="alert"
                  aria-live="assertive"
                  className="bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 rounded-2xl p-3 text-[12px] flex items-start gap-2"
                >
                  <AlertCircle
                    className="w-4 h-4 text-[var(--semantic-danger)] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 space-y-0.5">
                    {nameMismatch ? (
                      <>
                        <p className="font-semibold text-[var(--semantic-danger)]">
                          {t('auth.support.nameMismatchTitle')}
                        </p>
                        <p className="text-[var(--text-ink-2)] leading-relaxed">
                          {nameMismatch.remainingAttempts > 0
                            ? t('auth.support.nameMismatchRemaining', {
                                count: nameMismatch.remainingAttempts,
                              })
                            : t('auth.support.nameLockedDesc')}
                        </p>
                      </>
                    ) : (
                      (() => {
                        const errCopy = getErrorCopy(
                          nameError,
                          t('auth.support.verifyNameContext'),
                          t
                        );
                        return (
                          <>
                            <p className="font-semibold text-[var(--semantic-danger)]">
                              {errCopy.title}
                            </p>
                            <p className="text-[var(--text-ink-2)] leading-relaxed">
                              {errCopy.description}
                            </p>
                          </>
                        );
                      })()
                    )}
                  </div>
                </div>
              </ErrorShake>
            )}
          </div>
        )}

        {/* =========================================
            STAGE 3: UNLOCKED QUICK TOPICS + LIVE CHAT THREAD
            ========================================= */}
        {step === 'chat' && (
          <>
            {/* Compact Verified Identity / Active Ticket Context Strip */}
            <div className="px-4 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2
                  className="w-4 h-4 text-[var(--semantic-success)] shrink-0"
                  aria-hidden="true"
                />
                <p className="text-[12px] text-[var(--text-ink)] truncate">
                  {activeNameLabel ? (
                    <>
                      <span className="font-semibold">{activeNameLabel}</span>
                      {activeNimLabel && (
                        <>
                          <span className="mx-1.5 text-[var(--text-ink-3)]" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono-tabular text-[var(--text-ink-2)]">
                            {activeNimLabel}
                          </span>
                        </>
                      )}
                    </>
                  ) : guestSession?.topicLabel ? (
                    <span className="font-semibold">{guestSession.topicLabel}</span>
                  ) : (
                    <span className="font-semibold">{t('auth.support.verifiedBanner')}</span>
                  )}
                </p>
              </div>
              {!guestSession && (
                <button
                  type="button"
                  onClick={() => resetToNimGate(false)}
                  className="text-[11.5px] font-medium text-[var(--text-ink-3)] hover:text-[var(--brand-text)] transition-colors shrink-0"
                >
                  {t('auth.support.switchNim')}
                </button>
              )}
            </div>

            {/* Main Scrollable Content: Quick Topic Shortcuts OR Live Message Stream */}
            <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3 bg-[var(--bg-canvas)]">
              {!guestSession ? (
                /* Pre-ticket Quick Issue Topic Shortcuts */
                <div className="space-y-3">
                  <div className="space-y-0.5 px-0.5">
                    <h3 className="text-[13.5px] font-semibold text-[var(--text-ink)]">
                      {t('auth.support.quickTopicsHeading')}
                    </h3>
                    <p className="text-[12px] text-[var(--text-ink-2)]">
                      {t('auth.support.quickTopicsSub')}
                    </p>
                  </div>

                  <div className="space-y-2" role="list">
                    {GUEST_SUPPORT_TOPICS.map((topic) => {
                      const isSelected = selectedTopicId === topic.id;
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => handleSelectTopic(topic)}
                          className={`w-full text-left px-3.5 py-3 rounded-2xl border transition-all flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                            isSelected
                              ? 'bg-[var(--brand-tint)] border-[var(--brand-action)]/45 shadow-xs'
                              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)]/60'
                          }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                              isSelected
                                ? 'bg-[var(--brand-action)] text-[var(--on-brand)]'
                                : 'bg-[var(--bg-surface-2)] text-[var(--brand-text)]'
                            }`}
                          >
                            {renderTopicIcon(topic.id)}
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-[12.5px] font-semibold text-[var(--text-ink)] leading-snug">
                              {t(topic.labelKey)}
                            </span>
                            <span className="block text-[11.5px] text-[var(--text-ink-3)] leading-snug mt-0.5">
                              {t(topic.descKey)}
                            </span>
                          </span>
                          {isSelected ? (
                            <CheckCircle2
                              className="w-4 h-4 text-[var(--brand-text)] shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronRight
                              className="w-4 h-4 text-[var(--text-ink-3)] shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : guestMessages.length === 0 ? (
                <div className="py-10 px-3 text-center space-y-1.5">
                  <MessageCircle
                    className="w-6 h-6 text-[var(--border-strong)] mx-auto"
                    aria-hidden="true"
                  />
                  <p className="text-xs font-medium text-[var(--text-ink-2)]">
                    {t('auth.support.emptyTitleReady')}
                  </p>
                  <p className="text-[11.5px] text-[var(--text-ink-3)] leading-relaxed max-w-[260px] mx-auto">
                    {t('auth.support.emptyDescReady')}
                  </p>
                </div>
              ) : (
                guestMessages.map((m) => {
                  const isImg =
                    m.attachment &&
                    (m.attachment.mimeType === 'image/png' ||
                      m.attachment.mimeType === 'image/jpeg' ||
                      m.attachment.mimeType === 'image/webp' ||
                      m.attachment.mimeType === 'image/gif') &&
                    m.attachment.dataUrl.startsWith(`data:${m.attachment.mimeType};base64,`);
                  const isDoc =
                    m.attachment &&
                    !isImg &&
                    (m.attachment.mimeType === 'application/pdf' ||
                      m.attachment.mimeType === 'text/plain' ||
                      m.attachment.mimeType === 'text/csv') &&
                    m.attachment.dataUrl.startsWith(`data:${m.attachment.mimeType};base64,`);

                  const isOwn = m.sender !== 'lecturer';

                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1.5 mb-1 px-1">
                        {!isOwn && (
                          <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                            {m.senderName}
                          </span>
                        )}
                        {!isOwn && (
                          <span className="text-[10.5px] font-medium text-[var(--brand-text)]">
                            {t('auth.support.staffBadge')}
                          </span>
                        )}
                        <span className="text-[10px] text-[var(--text-ink-3)] font-mono-tabular">
                          {formatGuestTimestamp(m.createdAt)}
                        </span>
                      </div>

                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[12.5px] leading-relaxed space-y-2 ${
                          isOwn
                            ? 'bg-[var(--brand-action)] text-[var(--on-brand)] rounded-br-md shadow-xs'
                            : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink)] rounded-bl-md shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
                        }`}
                      >
                        {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                        {isImg && m.attachment && (
                          <img
                            src={m.attachment.dataUrl}
                            alt={m.attachment.name}
                            className="max-h-40 rounded-xl border border-black/10"
                          />
                        )}
                        {isDoc && m.attachment && (
                          <a
                            href={m.attachment.dataUrl}
                            download={m.attachment.name}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border transition-colors ${
                              isOwn
                                ? 'bg-[var(--on-brand)]/15 border-[var(--on-brand)]/25 text-[var(--on-brand)]'
                                : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate max-w-[160px] text-[11.5px] font-medium">
                              {m.attachment.name}
                            </span>
                            <Download className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Poll retry notice */}
              {guestPollFailures > 0 && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-2.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 text-[11px] flex items-center justify-between gap-2"
                >
                  <div className="flex items-start gap-1.5 text-[var(--semantic-warning)]">
                    <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {guestPollCountdownMs > 0
                        ? t('auth.support.pollRetrying', {
                            attempt: guestPollFailures,
                            duration: formatRetryAfter(guestPollCountdownMs, t),
                          })
                        : t('auth.support.pollReconnecting', {
                            attempt: guestPollFailures,
                          })}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setGuestPollTrigger((n) => n + 1)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/35 text-[var(--text-ink)] font-medium shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>{t('common.retry')}</span>
                  </button>
                </div>
              )}

              {/* Status notice */}
              {guestNotice && (
                <p className="text-[11px] text-[var(--semantic-success)] text-center px-2">
                  {guestNotice}
                </p>
              )}

              {/* Send error or cooldown */}
              {Boolean(guestError || guestCooldownMs > 0) && (() => {
                const errCopy = getErrorCopy(guestError, t('auth.support.messageContext'), t);
                return (
                  <div
                    role="alert"
                    aria-live="assertive"
                    className="p-2.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 text-[11px] flex items-start gap-2"
                  >
                    <AlertCircle
                      className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--semantic-danger)]">{errCopy.title}</p>
                      <p className="text-[var(--text-ink-2)] mt-0.5">
                        {guestCooldownMs > 0
                          ? t('auth.support.rateLimitHint', {
                              duration: formatRetryAfter(guestCooldownMs, t),
                            })
                          : errCopy.description}
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Resolved state banner with Start New Ticket action */}
              {guestSession && guestStatus === 'resolved' && (
                <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 text-center space-y-2.5">
                  <p className="text-[12px] font-medium text-[var(--text-ink-2)]">
                    {t('auth.support.resolvedBannerTitle')}
                  </p>
                  <button
                    type="button"
                    onClick={() => resetToNimGate(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl btn-brand text-[12px] font-semibold transition-colors"
                  >
                    <span>{t('auth.support.startNewTicket')}</span>
                  </button>
                </div>
              )}

              <div ref={guestEndRef} />
            </div>

            {/* Unlocked Intercom Composer */}
            {guestStatus !== 'resolved' && (
              <form
                onSubmit={handleSendGuestMessage}
                className="px-3.5 pt-2.5 pb-3 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] space-y-2 shrink-0"
              >
                {!guestSession && selectedTopic && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] text-[11px] text-[var(--text-ink-2)]">
                    <span className="truncate">
                      <span className="text-[var(--text-ink-3)]">
                        {t('auth.support.selectedTopicLabel')}:{' '}
                      </span>
                      <span className="font-medium text-[var(--text-ink)]">
                        {t(selectedTopic.labelKey)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedTopicId(null)}
                      aria-label={t('auth.support.clearTopicAria')}
                      className="text-[var(--text-ink-3)] hover:text-[var(--text-ink)] shrink-0"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <textarea
                    ref={composerRef}
                    rows={2}
                    maxLength={4000}
                    value={guestInput}
                    onChange={(event) => setGuestInput(event.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder={t('auth.support.composerPlaceholder')}
                    className="flex-1 min-w-0 px-3 py-2 text-[12.5px] leading-snug bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-xl text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] resize-none focus:outline-none focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--brand-action)]/30 focus:border-[var(--brand-action)]"
                  />
                  <button
                    type="submit"
                    disabled={!guestInput.trim() || guestSending || guestCooldownMs > 0}
                    aria-label={t('auth.support.sendAria')}
                    className="h-10 w-10 rounded-xl btn-brand disabled:opacity-40 flex items-center justify-center transition-all active:scale-95 shrink-0"
                  >
                    {guestSending ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 px-0.5 text-[10.5px] text-[var(--text-ink-3)]">
                  <span className="truncate">{t('auth.support.privacyHint')}</span>
                  {guestInput.length > 3200 && (
                    <span className="font-mono-tabular shrink-0">
                      {guestInput.length}/4000
                    </span>
                  )}
                </div>
              </form>
            )}
          </>
        )}
      </AnimatedPopover>
    </>
  );
};
