import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  MessageSquare,
  RefreshCw,
  Send,
  Shield,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import {
  api,
  generateRequestId,
  unwrapResult,
  type GuestAttachment,
  type GuestMessage,
  type GuestSession,
} from '../data/api';
import { UserRole } from '../types/lms';
import { LarasLogo } from './LarasLogo';
import { ThemeToggle } from './ThemeToggle';
import {
  computeRetryDelayMs,
  formatRetryAfterIndonesian,
  getErrorCopy,
} from './states';

interface LoginPageProps {
  initialResetToken?: string;
}

function newestGuestMessages(messages: GuestMessage[]) {
  return [...messages].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt)).slice(-100);
}

export const LoginPage: React.FC<LoginPageProps> = ({ initialResetToken }) => {
  const { workspaceClaimed, login, bootstrapWorkspace, pushToast } = useLMS();

  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>(
    initialResetToken ? 'reset' : 'login'
  );
  const [identifier, setIdentifier] = useState('elena.rostova@larasv2.test');
  const [password, setPassword] = useState('');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapRole, setBootstrapRole] = useState<UserRole>('dosen');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Forgot & Reset password states
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotInfo, setForgotInfo] = useState<{ message: string } | null>(null);
  const [resetToken, setResetToken] = useState(initialResetToken ?? '');
  const [newPassword, setNewPassword] = useState('');

  // Guest Support Chat Popup (Tamu)
  const [supportOpen, setSupportOpen] = useState(false);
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

  useEffect(() => { guestMessagesRef.current = guestMessages; }, [guestMessages]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('laras-guest-support');
      if (!raw) return;
      const session = JSON.parse(raw) as GuestSession;
      if (!session.ref || !session.token) return;
      setGuestSession(session);
      const messages = JSON.parse(sessionStorage.getItem(`laras-guest-support-messages:${session.ref}`) || '[]') as GuestMessage[];
      setGuestMessages(messages.filter((message) => message.sender === 'guest').slice(-100));
    } catch { /* storage may be unavailable or malformed */ }
  }, []);

  useEffect(() => { closedSince.current = supportOpen ? null : (closedSince.current ?? Date.now()); }, [supportOpen]);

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
      if (document.visibilityState !== 'visible') { timer = window.setTimeout(run, isOpen ? 10_000 : 60_000); return; }
      {
        try {
          const key = `laras-guest-support-lease:${guestSession.ref}`;
          const lease = JSON.parse(localStorage.getItem(key) || 'null') as { owner?: string; expiresAt?: number } | null;
          if (lease?.owner !== leaseOwner.current && (lease?.expiresAt ?? 0) > Date.now()) { timer = window.setTimeout(run, 60_000); return; }
          localStorage.setItem(key, JSON.stringify({ owner: leaseOwner.current, expiresAt: Date.now() + 90_000 }));
        } catch { /* storage can be blocked */ }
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
        const copy = getErrorCopy(err, 'memeriksa balasan dukungan');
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
  }, [guestSession, supportOpen, guestStatus, guestPollTrigger]);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset');
    }
  }, [initialResetToken]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await bootstrapWorkspace(bootstrapPassword, bootstrapRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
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
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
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
      setError(err instanceof Error ? err.message : 'Unable to send reset link.');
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
      pushToast('Password reset complete. Sign in with your new password.', 'success');
      setMode('login');
      setPassword('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendGuestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!guestSession && !guestNim.trim()) || !guestInput.trim() || guestSending || guestCooldownMs > 0) return;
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
        try { sessionStorage.setItem('laras-guest-support', JSON.stringify(session)); } catch { /* storage may be unavailable */ }
        const own = { id: `local-${Date.now()}`, sender: 'guest' as const, senderName: 'Tamu', body: text, createdAt: new Date().toISOString() };
        setGuestMessages([own]);
        try { sessionStorage.setItem(`laras-guest-support-messages:${session.ref}`, JSON.stringify([own])); } catch { /* storage may be unavailable */ }
        setGuestInput('');
        setGuestNotice('Pesan diterima. Dosen akan membalas di sini jika akun terdaftar.');
        return;
      }
      const data = unwrapResult(
        await api.support.guestMessage(session, text, generateRequestId())
      );
      const own = { ...data.message, sender: 'guest' as const };
      setGuestMessages((prev) => {
        const next = newestGuestMessages([...prev, own]);
        try { sessionStorage.setItem(`laras-guest-support-messages:${session!.ref}`, JSON.stringify(next.filter((message) => message.sender === 'guest'))); } catch { /* storage may be unavailable */ }
        return next;
      });
      setGuestInput('');
      setGuestNotice(data.statusNotice);
    } catch (err) {
      setGuestError(err);
      const copy = getErrorCopy(err, 'pesan dukungan');
      if (copy.kind === 'rate_limited') {
        setGuestCooldownMs(copy.retryAfterMs ?? 5000);
      }
    } finally {
      setGuestSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] flex flex-col justify-between">
      {/* Compact Header */}
      <header className="px-6 py-4 flex items-center justify-between max-w-5xl w-full mx-auto">
        <LarasLogo variant="full" size="md" showTagline={true} />

        <div className="flex items-center gap-2.5">
          <ThemeToggle variant="icon" />
          <button
            type="button"
            onClick={() => { setSupportOpen(true); setGuestUnread(0); }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] border border-[var(--border-subtle)] rounded-xl transition-colors whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[var(--brand-text)]" />
            <span>Contact Support (Tamu)</span>
            {guestUnread > 0 && (
              <span aria-label="Unread support reply" className="w-2 h-2 rounded-full bg-[var(--brand-action)]" />
            )}
          </button>
        </div>
      </header>

      {/* Main Card */}
      <main className="flex-1 flex items-center justify-center px-5 py-8">
        <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-7 space-y-6 shadow-[var(--card-shadow)]">
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-ink)]">
              {!workspaceClaimed && mode === 'login'
                ? 'Set Up Your LARAS Workspace'
                : mode === 'forgot'
                ? 'Reset Your Password'
                : mode === 'reset'
                ? 'Choose a New Password'
                : 'Sign in to LARAS'}
            </h1>
            <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">
              {!workspaceClaimed && mode === 'login'
                ? 'Choose a password to activate your faculty (Dosen) and student (Mahasiswa) accounts.'
                : mode === 'forgot'
                ? 'Enter your verified university or recovery email to receive a 30-minute reset link.'
                : mode === 'reset'
                ? 'Enter your reset token and set a new password (min 8 characters).'
                : 'Sign in with your university email or NIM. Sessions stay active for 1 year across tabs.'}
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3.5 bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 rounded-xl text-sm text-[var(--semantic-danger)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* FIRST-RUN ATOMIC WORKSPACE CLAIM (when no env password configured yet) */}
          {!workspaceClaimed && mode === 'login' ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--text-ink-2)]">Enter first as</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBootstrapRole('dosen')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      bootstrapRole === 'dosen'
                        ? 'bg-[var(--brand-tint)] border-[var(--brand-action)] text-[var(--text-ink)]'
                        : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    <p className="text-sm font-semibold">Dosen (Lecturer)</p>
                    <p className="text-xs text-[var(--text-ink-3)] mt-0.5">Dr. Elena Rostova</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBootstrapRole('mahasiswa')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      bootstrapRole === 'mahasiswa'
                        ? 'bg-[var(--brand-tint)] border-[var(--brand-action)] text-[var(--text-ink)]'
                        : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    <p className="text-sm font-semibold">Mahasiswa</p>
                    <p className="text-xs text-[var(--text-ink-3)] mt-0.5">Maya Chen · 230610042</p>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="setup-pw" className="block text-xs font-medium text-[var(--text-ink-2)]">
                  Create workspace password (min 8 characters)
                </label>
                <input
                  id="setup-pw"
                  type="password"
                  minLength={8}
                  required
                  value={bootstrapPassword}
                  onChange={(e) => setBootstrapPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 btn-brand disabled:opacity-50 text-sm font-medium rounded-xl transition-colors"
              >
                {submitting ? 'Setting up…' : 'Set Password & Sign In'}
              </button>

              <p className="text-xs text-[var(--text-ink-3)] leading-relaxed">
                This password is hashed with scrypt on the server and unlocks both seeded accounts (
                <span className="font-mono-tabular text-[var(--text-ink-2)]">elena.rostova@larasv2.test</span> and NIM{' '}
                <span className="font-mono-tabular text-[var(--text-ink-2)]">230610042</span>) so you can sign out and test
                both roles anytime.
              </p>
            </form>
          ) : mode === 'login' ? (
            <form onSubmit={handleSignIn} className="space-y-4">
              {/* Quick account fill helpers (email/NIM only, never passwords) */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[var(--text-ink-3)]">Account:</span>
                <button
                  type="button"
                  onClick={() => setIdentifier('elena.rostova@larasv2.test')}
                  className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] font-medium transition-colors"
                >
                  Dosen (Dr. Elena)
                </button>
                <button
                  type="button"
                  onClick={() => setIdentifier('230610042')}
                  className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] font-medium transition-colors"
                >
                  Mahasiswa (NIM 230610042)
                </button>
                <button
                  type="button"
                  onClick={() => setIdentifier('230610048')}
                  className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] font-medium transition-colors"
                >
                  First-Login Student (230610048)
                </button>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-id" className="block text-xs font-medium text-[var(--text-ink-2)]">
                  Email or NIM
                </label>
                <input
                  id="login-id"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="name@laraslernen.com or 230610042"
                  className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="login-pw" className="block text-xs font-medium text-[var(--text-ink-2)]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setForgotInfo(null);
                      setMode('forgot');
                    }}
                    className="text-xs font-medium text-[var(--brand-text)] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  id="login-pw"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 btn-brand disabled:opacity-50 text-sm font-medium rounded-xl transition-colors"
              >
                {submitting ? 'Signing in…' : 'Sign In'}
              </button>

              <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-ink-3)]">
                <span className="inline-flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  Rate-limited & synced across tabs
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('reset');
                  }}
                  className="text-[var(--brand-text)] hover:underline font-medium"
                >
                  Have a reset token?
                </button>
              </div>
            </form>
          ) : mode === 'forgot' ? (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="forgot-email" className="block text-xs font-medium text-[var(--text-ink-2)]">
                  Verified email address
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="name@laraslernen.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 btn-brand disabled:opacity-50 text-sm font-medium rounded-xl"
              >
                Send 30-Minute Reset Link
              </button>

              {forgotInfo && (
                <div className="p-3.5 bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/35 rounded-xl text-xs text-[var(--semantic-success)]">
                  <p className="flex items-start gap-1.5 font-medium leading-relaxed">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{forgotInfo.message}</span>
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-center text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
              >
                Back to sign in
              </button>
            </form>
          ) : (
            <form onSubmit={handleResetSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="reset-tok" className="block text-xs font-medium text-[var(--text-ink-2)]">
                  Reset Token (valid 30 minutes)
                </label>
                <input
                  id="reset-tok"
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs font-mono-tabular bg-[var(--bg-surface-2)] text-[var(--text-ink)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="reset-pw" className="block text-xs font-medium text-[var(--text-ink-2)]">
                  New Password (min 8 characters)
                </label>
                <input
                  id="reset-pw"
                  type="password"
                  minLength={8}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg-surface-2)] text-[var(--text-ink)] border border-[var(--border-strong)] rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 btn-brand disabled:opacity-50 text-sm font-medium rounded-xl"
              >
                Update Password
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-center text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
              >
                Back to sign in
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="py-4 px-5 text-center text-xs text-[var(--text-ink-3)]">
        LARAS Academic Workspace · laraslernen.com · Tamu (Guests) can reach faculty support via the Support button above.
      </footer>

      {/* =========================================
          GUEST SUPPORT CHAT POPUP (Section 10)
          Unknown NIMs get identical UI; nothing stored on server!
          ========================================= */}
      {supportOpen && (
        <div
          className="fixed bottom-5 right-5 z-50 w-[360px] max-w-[calc(100vw-2rem)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          role="dialog"
          aria-label="Guest Support Chat"
        >
          <div className="px-4 py-3.5 bg-[var(--control-dark)] dark:bg-[var(--bg-surface-2)] text-[var(--on-control-dark)] flex items-center justify-between border-b border-[var(--border-subtle)]/20">
            <div>
              <p className="text-sm font-semibold flex items-center gap-2">
                <span>LARAS Live Support</span>
              </p>
              <p className="text-[11px] text-[var(--on-control-dark)]/80">Send a message to contact support</p>
            </div>
            <button
              onClick={() => setSupportOpen(false)}
              aria-label="Close support chat"
              className="p-1 text-[var(--on-control-dark)]/80 hover:text-[var(--on-control-dark)] rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={guestNim}
                disabled={Boolean(guestSession)}
                onChange={(e) => {
                  setGuestNim(e.target.value);
                }}
                placeholder="Enter your NIM (e.g. 230610042)"
                className="flex-1 px-3 py-1.5 text-sm font-mono-tabular bg-[var(--bg-surface)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>
            {guestUnread > 0 && (
              <p className="text-xs font-medium text-[var(--brand-text)]">
                {guestUnread} new reply from faculty
              </p>
            )}
          </div>

          <div className="h-56 overflow-y-auto p-4 space-y-3 bg-[var(--bg-surface)]">
            {guestMessages.length === 0 ? (
              <p className="text-xs text-[var(--text-ink-3)] text-center py-8">
                {guestSession
                  ? 'Your support conversation is ready.'
                  : 'Enter your NIM and message. If it is registered, a lecturer can reply here.'}
              </p>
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

                return (
                  <div
                    key={m.id}
                    className={`p-3 rounded-xl text-xs space-y-1.5 ${
                      m.sender === 'lecturer'
                        ? 'bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25 text-[var(--text-ink)] mr-4'
                        : 'bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-ink)] ml-4'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-ink-3)]">
                      <span className="font-semibold text-[var(--text-ink-2)]">{m.senderName}</span>
                      <span>{m.createdAt}</span>
                    </div>
                    {m.body && <p className="leading-relaxed whitespace-pre-wrap break-words">{m.body}</p>}
                    {isImg && m.attachment && (
                      <img
                        src={m.attachment.dataUrl}
                        alt={m.attachment.name}
                        className="max-h-36 rounded-lg border border-[var(--border-subtle)]"
                      />
                    )}
                    {isDoc && m.attachment && (
                      <a
                        href={m.attachment.dataUrl}
                        download={m.attachment.name}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <FileText className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                        <span className="truncate max-w-[160px]">{m.attachment.name}</span>
                        <Download className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                );
              })
            )}
            {guestPollFailures > 0 && (
              <div
                role="status"
                aria-live="polite"
                className="p-2.5 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 text-[11px] flex items-center justify-between gap-2"
              >
                <div className="flex items-start gap-1.5 text-[var(--semantic-warning)]">
                  <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {guestPollCountdownMs > 0
                      ? `Koneksi terganggu (percobaan ke-${guestPollFailures}). Memeriksa ulang dalam ${formatRetryAfterIndonesian(guestPollCountdownMs)}.`
                      : `Mencoba menghubungkan ulang (percobaan ke-${guestPollFailures})...`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setGuestPollTrigger((n) => n + 1)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/40 text-[var(--text-ink)] font-medium shrink-0"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  Coba
                </button>
              </div>
            )}
            {guestNotice && (
              <p className="text-[11px] text-[var(--semantic-success)] text-center">{guestNotice}</p>
            )}
            {Boolean(guestError || guestCooldownMs > 0) && (() => {
              const errCopy = getErrorCopy(guestError, 'pesan dukungan');
              return (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="p-2.5 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/35 text-[11px] flex items-start gap-1.5"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--semantic-danger)]">{errCopy.title}</p>
                    <p className="text-[var(--text-ink-2)] mt-0.5">
                      {guestCooldownMs > 0
                        ? `Batas pengiriman tercapai. Tunggu ${formatRetryAfterIndonesian(guestCooldownMs)} sebelum mengirim lagi. Pesan Anda tetap aman.`
                        : errCopy.description}
                    </p>
                  </div>
                </div>
              );
            })()}
            <div ref={guestEndRef} />
          </div>

          <form
            onSubmit={handleSendGuestMessage}
            className="p-3 border-t border-[var(--border-subtle)] flex items-center gap-2 bg-[var(--bg-surface-2)]"
          >
            <input
              type="text"
              value={guestInput}
              onChange={(e) => setGuestInput(e.target.value)}
              placeholder="Tulis pesan Anda..."
              className="flex-1 px-3 py-2 text-xs bg-[var(--bg-surface)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
            <button
              type="submit"
              disabled={
                (!guestSession && !guestNim.trim()) ||
                !guestInput.trim() ||
                guestSending ||
                guestCooldownMs > 0
              }
              aria-label="Send support message"
              className="px-2.5 py-2 btn-brand disabled:opacity-40 rounded-lg inline-flex items-center gap-1 text-[11px] font-semibold"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              {guestCooldownMs > 0 ? (
                <span>{formatRetryAfterIndonesian(guestCooldownMs)}</span>
              ) : null}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
