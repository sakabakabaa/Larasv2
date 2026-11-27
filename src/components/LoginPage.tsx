import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useI18n, type TKey } from '../i18n';
import {
  api,
  generateRequestId,
  unwrapResult,
  type GuestMessage,
  type GuestSession,
} from '../data/api';
import { UserRole } from '../types/lms';
import { LanguageSwitcher } from './LanguageSwitcher';
import { LarasLogo } from './LarasLogo';
import { LoginWorldMapBackground } from './LoginWorldMapBackground';
import { ThemeToggle } from './ThemeToggle';
import {
  computeRetryDelayMs,
  formatRetryAfter,
  getErrorCopy,
} from './states';
import { AnimatedAccordion, AnimatedPopover, ErrorShake } from './motion';

interface LoginPageProps {
  initialResetToken?: string;
}

interface DemoAccount {
  readonly roleKey: TKey;
  readonly name?: string;
  readonly nameKey?: TKey;
  readonly identifier: string;
}

const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    roleKey: 'auth.role.lecturer',
    name: 'Dr. Elena Rostova',
    identifier: 'elena.rostova@larasv2.test',
  },
  {
    roleKey: 'auth.role.student',
    name: 'Maya Chen',
    identifier: '230610042',
  },
  {
    roleKey: 'auth.demo.firstLogin',
    nameKey: 'auth.demo.mustChangePassword',
    identifier: '230610048',
  },
] as const;

function newestGuestMessages(messages: GuestMessage[]) {
  return [...messages]
    .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
    .slice(-100);
}

export const LoginPage: React.FC<LoginPageProps> = ({ initialResetToken }) => {
  const { workspaceClaimed, login, bootstrapWorkspace, pushToast } = useLMS();
  const { t, formatTime } = useI18n();

  const formatGuestTimestamp = (raw: string): string => {
    const parsed = Date.parse(raw);
    if (Number.isNaN(parsed)) return raw;
    return formatTime(parsed);
  };

  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>(
    initialResetToken ? 'reset' : 'login'
  );
  const [identifier, setIdentifier] = useState('elena.rostova@larasv2.test');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [quickFillOpen, setQuickFillOpen] = useState(false);
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapRole, setBootstrapRole] = useState<UserRole>('dosen');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Forgot & Reset password states
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotInfo, setForgotInfo] = useState<{ message: string } | null>(null);
  const [resetToken, setResetToken] = useState(initialResetToken ?? '');
  const [newPassword, setNewPassword] = useState('');

  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  // Guest Support Chat Popover Sheet (Bantuan Tamu)
  const [supportOpen, setSupportOpen] = useState(false);
  const [helpPromptDismissed, setHelpPromptDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('laras-login-help-prompt-dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [helpPromptVisible, setHelpPromptVisible] = useState(false);
  const [guestNim, setGuestNim] = useState('');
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
  const guestEndRef = useRef<HTMLDivElement | null>(null);
  const guestMessagesRef = useRef(guestMessages);
  const leaseOwner = useRef(`${Date.now()}-${Math.random()}`);
  const closedSince = useRef<number | null>(null);

  useEffect(() => {
    guestMessagesRef.current = guestMessages;
  }, [guestMessages]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('laras-guest-support');
      if (!raw) return;
      const session = JSON.parse(raw) as GuestSession;
      if (!session.ref || !session.token) return;
      setGuestSession(session);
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
      sessionStorage.setItem('laras-login-help-prompt-dismissed', '1');
    } catch {
      /* storage may be unavailable */
    }
  };

  useEffect(() => {
    if (supportOpen) {
      guestEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [supportOpen, guestMessages.length]);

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
    if (!guestSession || guestStatus === 'resolved') return;
    let stopped = false;
    let failures = 0;
    let timer = 0;
    const run = async () => {
      if (stopped) return;
      const isOpen = supportOpen;
      if (!isOpen && closedSince.current !== null && Date.now() - closedSince.current >= 30 * 60_000) return;
      if (document.visibilityState !== 'visible') {
        timer = window.setTimeout(run, isOpen ? 10_000 : 60_000);
        return;
      }
      {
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
    timer = window.setTimeout(run, guestPollTrigger > 0 ? 100 : supportOpen ? 10_000 : 60_000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [guestSession, supportOpen, guestStatus, guestPollTrigger, t]);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset');
    }
  }, [initialResetToken]);

  const switchMode = (nextMode: 'login' | 'forgot' | 'reset') => {
    setError('');
    setShowPassword(false);
    if (nextMode === 'forgot') {
      setForgotInfo(null);
    }
    setMode(nextMode);
  };

  const handleSelectDemoAccount = (nextIdentifier: string) => {
    setIdentifier(nextIdentifier);
    setError('');
    setQuickFillOpen(false);
    window.requestAnimationFrame(() => {
      passwordInputRef.current?.focus();
    });
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await bootstrapWorkspace(bootstrapPassword, bootstrapRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.bootstrap.errorFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(identifier, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.login.errorFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = unwrapResult(
        await api.auth.forgotPassword(forgotEmail, generateRequestId())
      );
      setForgotInfo({ message: data.message });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.forgot.errorFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      unwrapResult(
        await api.auth.resetPassword(resetToken, newPassword, generateRequestId())
      );
      pushToast(t('auth.reset.successToast'), 'success');
      switchMode('login');
      setPassword('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.reset.errorFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendGuestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      (!guestSession && !guestNim.trim()) ||
      !guestInput.trim() ||
      guestSending ||
      guestCooldownMs > 0
    ) {
      return;
    }
    const text = guestInput.trim();
    setGuestSending(true);
    setGuestError(null);
    setGuestNotice('');
    try {
      let session = guestSession;
      if (!session) {
        session = unwrapResult(
          await api.support.guestStart(guestNim.trim(), text, generateRequestId())
        );
        setGuestSession(session);
        try {
          sessionStorage.setItem('laras-guest-support', JSON.stringify(session));
        } catch {
          /* storage may be unavailable */
        }
        const own = {
          id: `local-${Date.now()}`,
          sender: 'guest' as const,
          senderName: t('common.you'),
          body: text,
          createdAt: new Date().toISOString(),
        };
        setGuestMessages([own]);
        try {
          sessionStorage.setItem(
            `laras-guest-support-messages:${session.ref}`,
            JSON.stringify([own])
          );
        } catch {
          /* storage may be unavailable */
        }
        setGuestInput('');
        setGuestNotice(t('auth.support.messageReceivedNotice'));
        return;
      }
      const data = unwrapResult(
        await api.support.guestMessage(session, text, generateRequestId())
      );
      const own = { ...data.message, sender: 'guest' as const, senderName: t('common.you') };
      setGuestMessages((prev) => {
        const next = newestGuestMessages([...prev, own]);
        try {
          sessionStorage.setItem(
            `laras-guest-support-messages:${session!.ref}`,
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
      setGuestError(err);
      const copy = getErrorCopy(err, t('auth.support.messageContext'), t);
      if (copy.kind === 'rate_limited') {
        setGuestCooldownMs(copy.retryAfterMs ?? 5000);
      }
    } finally {
      setGuestSending(false);
    }
  };

  const isBootstrapMode = !workspaceClaimed && mode === 'login';
  const headingText = isBootstrapMode
    ? t('auth.bootstrap.title')
    : mode === 'forgot'
    ? t('auth.forgot.title')
    : mode === 'reset'
    ? t('auth.reset.title')
    : t('auth.login.title');

  const subtitleText = isBootstrapMode
    ? t('auth.bootstrap.subtitle')
    : mode === 'forgot'
    ? t('auth.forgot.subtitle')
    : mode === 'reset'
    ? t('auth.reset.subtitle')
    : t('auth.login.subtitle');

  return (
    <div className="relative min-h-screen ios-login-canvas text-[var(--text-ink)] flex flex-col justify-between overflow-hidden selection:bg-[var(--brand-tint)] selection:text-[var(--brand-text)]">
      {/* Interactive LARAS Dotted World Map Background */}
      <LoginWorldMapBackground />

      {/* Floating Minimal Top Utility Bar */}
      <header
        data-map-keep
        className="relative z-10 w-full max-w-5xl mx-auto px-5 sm:px-8 pt-5 pb-2 flex items-center justify-between gap-4"
      >
        <LarasLogo variant="full" size="sm" showTagline={false} />

        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher variant="compact" />
          <ThemeToggle variant="icon" className="rounded-full min-w-[40px] min-h-[40px]" />
        </div>
      </header>

      {/* Main Centered Apple ID / iCloud Frosted Sheet */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 py-8 sm:py-12">
        <div data-map-keep className="w-full max-w-[420px] space-y-4">
          <section
            aria-labelledby="auth-sheet-title"
            className="ios-sheet rounded-[28px] p-7 sm:p-9 space-y-6"
          >
            {/* Back navigation for secondary modes */}
            {(mode === 'forgot' || mode === 'reset') && (
              <div className="-mt-1 -mb-2">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors py-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('auth.backToSignIn')}</span>
                </button>
              </div>
            )}

            {/* Centered Emblem & Heading */}
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="w-16 h-16 rounded-[20px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--tile-shadow)] flex items-center justify-center">
                <LarasLogo variant="icon" size="lg" />
              </div>

              <div className="space-y-1.5">
                <h1
                  id="auth-sheet-title"
                  className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-ink)]"
                >
                  {headingText}
                </h1>
                <p className="text-[13.5px] text-[var(--text-ink-2)] leading-relaxed max-w-[32ch] mx-auto">
                  {subtitleText}
                </p>
              </div>
            </div>

            {/* Inline Semantic Error Banner */}
            {error && (
              <ErrorShake triggerKey={error}>
                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2.5 p-3.5 bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 rounded-2xl text-[13px] text-[var(--semantic-danger)] leading-snug"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              </ErrorShake>
            )}

            {/* MODE 1: FIRST-RUN WORKSPACE CLAIM */}
            {isBootstrapMode ? (
              <form onSubmit={handleBootstrap} className="space-y-5">
                <div className="space-y-2">
                  <span className="block text-xs font-medium text-[var(--text-ink-2)] text-center">
                    {t('auth.bootstrap.initialRoleLabel')}
                  </span>
                  <div
                    role="radiogroup"
                    aria-label={t('auth.bootstrap.initialRoleAria')}
                    className="grid grid-cols-2 gap-1 p-1 rounded-[16px] bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={bootstrapRole === 'dosen'}
                      onClick={() => setBootstrapRole('dosen')}
                      className={`py-2.5 px-3 rounded-[12px] text-center transition-all ${
                        bootstrapRole === 'dosen'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs border border-[var(--border-subtle)]'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)] border border-transparent'
                      }`}
                    >
                      <p className="text-[13px] font-semibold">{t('auth.role.lecturer')}</p>
                      <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                        {DEMO_ACCOUNTS[0].name}
                      </p>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={bootstrapRole === 'mahasiswa'}
                      onClick={() => setBootstrapRole('mahasiswa')}
                      className={`py-2.5 px-3 rounded-[12px] text-center transition-all ${
                        bootstrapRole === 'mahasiswa'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs border border-[var(--border-subtle)]'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)] border border-transparent'
                      }`}
                    >
                      <p className="text-[13px] font-semibold">{t('auth.role.student')}</p>
                      <p className="text-[11px] text-[var(--text-ink-3)] font-mono-tabular truncate">
                        {DEMO_ACCOUNTS[1].identifier}
                      </p>
                    </button>
                  </div>
                </div>

                <div className="ios-input-group">
                  <div className="px-4 py-3 flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <label
                        htmlFor="setup-pw"
                        className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                      >
                        {t('auth.bootstrap.passwordLabel')}
                      </label>
                      <input
                        id="setup-pw"
                        type={showPassword ? 'text' : 'password'}
                        minLength={8}
                        required
                        autoComplete="new-password"
                        value={bootstrapPassword}
                        onChange={(e) => setBootstrapPassword(e.target.value)}
                        placeholder={t('auth.bootstrap.passwordPlaceholder')}
                        className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? t('auth.login.hidePassword')
                          : t('auth.login.showPassword')
                      }
                      className="inline-flex items-center justify-center w-10 h-10 -mr-1.5 rounded-full text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors shrink-0"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-5 btn-brand disabled:opacity-50 text-[15px] font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>
                    {submitting ? t('auth.bootstrap.submitting') : t('auth.bootstrap.submit')}
                  </span>
                </button>

                <p className="text-[12px] text-[var(--text-ink-3)] text-center leading-relaxed">
                  {t('auth.bootstrap.hint', {
                    email: DEMO_ACCOUNTS[0].identifier,
                    nim: DEMO_ACCOUNTS[1].identifier,
                  })}
                </p>
              </form>
            ) : mode === 'login' ? (
              /* MODE 2: STANDARD SIGN-IN */
              <form onSubmit={handleSignIn} className="space-y-5">
                <div className="ios-input-group">
                  <div className="px-4 py-3">
                    <label
                      htmlFor="login-id"
                      className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                    >
                      {t('auth.login.identifierLabel')}
                    </label>
                    <input
                      id="login-id"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={t('auth.login.identifierPlaceholder')}
                      className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                    />
                  </div>

                  <div className="h-px bg-[var(--border-subtle)] mx-4" aria-hidden="true" />

                  <div className="px-4 py-3 flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <label
                        htmlFor="login-pw"
                        className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                      >
                        {t('auth.login.passwordLabel')}
                      </label>
                      <input
                        ref={passwordInputRef}
                        id="login-pw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t('auth.login.passwordPlaceholder')}
                        className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? t('auth.login.hidePassword')
                          : t('auth.login.showPassword')
                      }
                      className="inline-flex items-center justify-center w-10 h-10 -mr-1.5 rounded-full text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors shrink-0"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-5 btn-brand disabled:opacity-50 text-[15px] font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>{submitting ? t('auth.login.submitting') : t('auth.login.submit')}</span>
                </button>

                <div className="flex items-center justify-center gap-2.5 text-[13px] text-[var(--text-ink-3)] pt-0.5">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="font-medium text-[var(--brand-text)] hover:underline whitespace-nowrap"
                  >
                    {t('auth.login.forgotLink')}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:underline whitespace-nowrap"
                  >
                    {t('auth.login.haveTokenLink')}
                  </button>
                </div>
              </form>
            ) : mode === 'forgot' ? (
              /* MODE 3: FORGOT PASSWORD */
              <form onSubmit={handleForgotSubmit} className="space-y-5">
                <div className="ios-input-group">
                  <div className="px-4 py-3">
                    <label
                      htmlFor="forgot-email"
                      className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                    >
                      {t('auth.forgot.emailLabel')}
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder={t('auth.forgot.emailPlaceholder')}
                      className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-5 btn-brand disabled:opacity-50 text-[15px] font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>
                    {submitting ? t('auth.forgot.submitting') : t('auth.forgot.submit')}
                  </span>
                </button>

                {forgotInfo && (
                  <div
                    role="status"
                    className="p-3.5 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-2xl text-[13px] text-[var(--semantic-success)]"
                  >
                    <p className="flex items-start gap-2 font-medium leading-relaxed">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{forgotInfo.message}</span>
                    </p>
                  </div>
                )}
              </form>
            ) : (
              /* MODE 4: TOKEN RESET */
              <form onSubmit={handleResetSubmit} className="space-y-5">
                <div className="ios-input-group">
                  <div className="px-4 py-3">
                    <label
                      htmlFor="reset-tok"
                      className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                    >
                      {t('auth.reset.tokenLabel')}
                    </label>
                    <input
                      id="reset-tok"
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder={t('auth.reset.tokenPlaceholder')}
                      className="w-full mt-0.5 text-[13px] font-mono-tabular bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                    />
                  </div>

                  <div className="h-px bg-[var(--border-subtle)] mx-4" aria-hidden="true" />

                  <div className="px-4 py-3 flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <label
                        htmlFor="reset-pw"
                        className="block text-[11px] font-medium text-[var(--text-ink-3)]"
                      >
                        {t('auth.reset.newPasswordLabel')}
                      </label>
                      <input
                        id="reset-pw"
                        type={showPassword ? 'text' : 'password'}
                        minLength={8}
                        required
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={t('auth.bootstrap.passwordPlaceholder')}
                        className="w-full mt-0.5 text-[15px] bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? t('auth.login.hidePassword')
                          : t('auth.login.showPassword')
                      }
                      className="inline-flex items-center justify-center w-10 h-10 -mr-1.5 rounded-full text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors shrink-0"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-5 btn-brand disabled:opacity-50 text-[15px] font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>
                    {submitting ? t('auth.reset.submitting') : t('auth.reset.submit')}
                  </span>
                </button>
              </form>
            )}
          </section>

          {/* Subtle Collapsible Demo Account Switcher (collapsed by default) */}
          {workspaceClaimed && mode === 'login' && (
            <div className="flex flex-col items-center">
              <button
                type="button"
                aria-expanded={quickFillOpen}
                aria-controls="demo-account-switcher"
                onClick={() => setQuickFillOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink-2)] transition-colors"
              >
                <span>{t('auth.demo.toggle')}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${quickFillOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              <AnimatedAccordion open={quickFillOpen} className="w-full">
                <div
                  id="demo-account-switcher"
                  className="mt-2 w-full rounded-[20px] bg-[var(--bg-surface)]/80 backdrop-blur-md border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden"
                >
                  {DEMO_ACCOUNTS.map((acc) => {
                    const isSelected = identifier.trim().toLowerCase() === acc.identifier.toLowerCase();
                    const displayName = acc.nameKey ? t(acc.nameKey) : acc.name ?? '';
                    return (
                      <button
                        key={acc.identifier}
                        type="button"
                        onClick={() => handleSelectDemoAccount(acc.identifier)}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          isSelected
                            ? 'bg-[var(--brand-tint-soft)]'
                            : 'hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-[var(--text-ink)] truncate">
                            {t(acc.roleKey)} · {displayName}
                          </p>
                          <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] truncate">
                            {acc.identifier}
                          </p>
                        </div>
                        <span className="text-[11px] font-medium text-[var(--brand-text)] shrink-0">
                          {isSelected ? t('auth.demo.selected') : t('auth.demo.fill')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </AnimatedAccordion>
            </div>
          )}
        </div>
      </main>

      {/* Quiet Footer */}
      <footer
        data-map-keep
        className="relative z-10 py-5 px-5 text-center text-xs text-[var(--text-ink-3)]"
      >
        <span>LARAS</span>
        <span className="mx-1.5" aria-hidden="true">·</span>
        <span>laraslernen.com</span>
        <span className="mx-1.5" aria-hidden="true">·</span>
        <span>{t('auth.footer.crossTabSession')}</span>
      </footer>

      {/* =========================================
          FLOATING BANTUAN CIRCULAR LAUNCHER + INCOMING PROMPT
          Matches logged-in desktop circular chat icon, paired with
          a delayed, dismissible incoming message bubble.
          Unknown NIMs get identical UI; nothing stored on server.
          ========================================= */}
      {!supportOpen && (
        <div
          data-map-keep
          className="fixed bottom-5 right-5 sm:bottom-6 sm:right-6 z-40 flex items-center gap-3"
        >
          {/* Delayed, Dismissible Incoming Help Message Bubble */}
          <div
            aria-hidden={!helpPromptVisible}
            className={`transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] origin-bottom-right ${
              helpPromptVisible
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
                : 'opacity-0 translate-y-1.5 scale-95 pointer-events-none'
            }`}
          >
            <div className="relative flex items-center gap-2 pl-3.5 pr-2 py-2.5 rounded-2xl rounded-br-sm bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-subtle)] shadow-[0_14px_34px_rgba(20,24,31,0.14)] max-w-[248px]">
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
                onClick={(e) => {
                  e.stopPropagation();
                  dismissHelpPrompt();
                }}
                aria-label={t('auth.support.dismissPromptAria')}
                className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Circular Crimson Floating Chat Icon Button */}
          <button
            type="button"
            onClick={() => {
              dismissHelpPrompt();
              setSupportOpen(true);
              setGuestUnread(0);
            }}
            aria-label={
              guestUnread > 0
                ? t('auth.support.openUnreadAria', { count: guestUnread })
                : t('auth.support.openAria')
            }
            aria-expanded={false}
            aria-haspopup="dialog"
            title={
              guestUnread > 0
                ? t('auth.support.openUnreadAria', { count: guestUnread })
                : t('auth.support.openAria')
            }
            className="relative inline-flex items-center justify-center w-[52px] h-[52px] rounded-full btn-brand shadow-[0_14px_34px_rgba(179,38,30,0.32)] hover:shadow-[0_18px_40px_rgba(179,38,30,0.4)] hover:-translate-y-0.5 active:scale-95 transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
          >
            <MessageCircle className="w-5 h-5" aria-hidden="true" />
            {guestUnread > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--bg-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)] shadow-xs font-mono-tabular text-[11px] font-bold leading-none inline-flex items-center justify-center"
              >
                {guestUnread > 99 ? '99+' : guestUnread}
              </span>
            )}
          </button>
        </div>
      )}

      <AnimatedPopover
        open={supportOpen}
        placement="top-right"
        role="dialog"
        ariaLabel={t('auth.support.dialogAria')}
        className="fixed bottom-5 right-5 sm:bottom-6 sm:right-6 z-50 w-[390px] max-w-[calc(100vw-2rem)] h-[520px] max-h-[calc(100vh-4rem)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-[0_22px_54px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden"
      >
          {/* Chat Header (matches FloatingChatWidget) */}
          <div className="px-4 py-3 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                <h2 className="text-[14px] font-semibold text-[var(--text-ink)] tracking-tight truncate">
                  {t('auth.support.title')}
                </h2>
              </div>
              <p className="text-[11px] text-[var(--text-ink-3)] font-medium truncate">
                {t('auth.support.subtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSupportOpen(false)}
              aria-label={t('auth.support.closeAria')}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)] transition-colors shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* NIM Identification Strip */}
          <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-1.5 shrink-0">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] focus-within:bg-[var(--bg-surface)] focus-within:ring-2 focus-within:ring-[var(--brand-action)]/40 focus-within:border-[var(--brand-action)]">
              <input
                type="text"
                value={guestNim}
                disabled={Boolean(guestSession)}
                onChange={(e) => setGuestNim(e.target.value)}
                aria-label={t('auth.support.nimAria')}
                placeholder={t('auth.support.nimPlaceholder')}
                className="flex-1 min-w-0 text-xs font-mono-tabular bg-transparent text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none disabled:opacity-70"
              />
              {guestSession && (
                <Lock
                  className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0"
                  aria-label={t('auth.support.nimLockedAria')}
                />
              )}
            </div>
            {guestUnread > 0 && (
              <p className="text-[11px] font-medium text-[var(--brand-text)]">
                {t('auth.support.unreadReplies', { count: guestUnread })}
              </p>
            )}
          </div>

          {/* Messages Stream (matches FloatingChatWidget bubbles) */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 bg-[var(--bg-canvas)]">
            {guestMessages.length === 0 ? (
              <div className="py-10 px-3 text-center space-y-1.5">
                <MessageCircle className="w-6 h-6 text-[var(--border-strong)] mx-auto" aria-hidden="true" />
                <p className="text-xs font-medium text-[var(--text-ink-2)]">
                  {guestSession
                    ? t('auth.support.emptyTitleReady')
                    : t('auth.support.emptyTitleStart')}
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] leading-relaxed max-w-[260px] mx-auto">
                  {guestSession
                    ? t('auth.support.emptyDescReady')
                    : t('auth.support.emptyDescStart')}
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
                        <span className="text-[10px] font-medium text-[var(--brand-text)]">
                          {t('auth.support.staffBadge')}
                        </span>
                      )}
                      <span className="text-[10px] text-[var(--text-ink-3)] font-mono-tabular">
                        {formatGuestTimestamp(m.createdAt)}
                      </span>
                    </div>

                    <div
                      className={`max-w-[84%] rounded-2xl px-3.5 py-2 text-[12.5px] leading-relaxed space-y-2 ${
                        isOwn
                          ? 'bg-[var(--brand-action)] text-[var(--on-brand)] rounded-br-md'
                          : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] rounded-bl-md shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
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

            {guestNotice && (
              <p className="text-[11px] text-[var(--semantic-success)] text-center px-2">
                {guestNotice}
              </p>
            )}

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
            <div ref={guestEndRef} />
          </div>

          {/* Composer (matches FloatingChatWidget) */}
          <form
            onSubmit={handleSendGuestMessage}
            className="px-3 py-2.5 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex items-end gap-2 shrink-0"
          >
            <input
              type="text"
              value={guestInput}
              onChange={(e) => setGuestInput(e.target.value)}
              disabled={guestStatus === 'resolved'}
              placeholder={
                guestStatus === 'resolved'
                  ? t('auth.support.composerResolvedPlaceholder')
                  : t('auth.support.composerPlaceholder')
              }
              className="flex-1 min-w-0 px-3 py-2 text-xs bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-xl text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)] disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={
                guestStatus === 'resolved' ||
                (!guestSession && !guestNim.trim()) ||
                !guestInput.trim() ||
                guestSending ||
                guestCooldownMs > 0
              }
              aria-label={t('auth.support.sendAria')}
              className="h-8 px-2.5 rounded-xl btn-brand disabled:opacity-45 flex items-center justify-center gap-1 text-[11px] font-semibold transition-colors shrink-0"
            >
              {guestSending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {guestCooldownMs > 0 ? (
                <span className="font-mono-tabular">
                  {formatRetryAfter(guestCooldownMs, t)}
                </span>
              ) : null}
            </button>
          </form>
      </AnimatedPopover>
    </div>
  );
};
