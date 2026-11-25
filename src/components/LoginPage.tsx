import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  MessageSquare,
  Send,
  Shield,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { apiRequest } from '../utils/apiClient';
import { UserRole } from '../types/lms';
import { LarasLogo } from './LarasLogo';
import { ThemeToggle } from './ThemeToggle';

interface LoginPageProps {
  initialResetToken?: string;
}

interface GuestAttachment {
  name: string;
  mimeType: string;
  sizeLabel: string;
  dataUrl: string;
}

interface GuestMessage {
  id: string;
  sender: 'guest' | 'lecturer';
  senderName: string;
  body: string;
  attachment?: GuestAttachment;
  createdAt: string;
}

export const LoginPage: React.FC<LoginPageProps> = ({ initialResetToken }) => {
  const { workspaceClaimed, login, bootstrapWorkspace, pushToast } = useLMS();

  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>(
    initialResetToken ? 'reset' : 'login'
  );
  const [identifier, setIdentifier] = useState('elena.rostova@alder.ac.id');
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
  const [guestNimLocked, setGuestNimLocked] = useState(false);
  const [guestInput, setGuestInput] = useState('');
  const [guestMessages, setGuestMessages] = useState<GuestMessage[]>([]);
  const [guestUnread, setGuestUnread] = useState(0);
  const [guestNotice, setGuestNotice] = useState('');
  const [guestWsLive, setGuestWsLive] = useState(false);
  const guestEndRef = useRef<HTMLDivElement | null>(null);
  const supportOpenRef = useRef(supportOpen);

  useEffect(() => {
    supportOpenRef.current = supportOpen;
    if (supportOpen && guestUnread > 0 && guestNim.trim()) {
      setGuestUnread(0);
      apiRequest('/api/support/guest/read', {
        method: 'POST',
        body: { nim: guestNim.trim() },
      }).catch(() => {});
    }
  }, [supportOpen, guestUnread, guestNim]);

  useEffect(() => {
    if (supportOpen) {
      guestEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [supportOpen, guestMessages.length]);

  // Live WebSocket stream for Guest Support replies (privacy-preserving: unknown NIMs stay silent)
  useEffect(() => {
    const cleanNim = guestNim.trim();
    if (!guestNimLocked || !cleanNim) {
      setGuestWsLive(false);
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let backoffMs = 1000;

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        ws = new WebSocket(`${protocol}//${window.location.host}/ws/chat`);
      } catch {
        return;
      }

      ws.onopen = () => {
        if (cancelled || !ws) return;
        backoffMs = 1000;
        ws.send(JSON.stringify({ type: 'guest_auth', nim: cleanNim }));
      };

      ws.onmessage = (ev) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(String(ev.data)) as {
            type?: string;
            message?: GuestMessage;
          };
          if (payload.type === 'guest:ready') {
            setGuestWsLive(true);
          } else if (payload.type === 'guest:message' && payload.message) {
            const incoming = payload.message;
            setGuestMessages((prev) =>
              prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
            );
            if (incoming.sender === 'lecturer') {
              if (supportOpenRef.current) {
                apiRequest('/api/support/guest/read', {
                  method: 'POST',
                  body: { nim: cleanNim },
                }).catch(() => {});
              } else {
                setGuestUnread((n) => n + 1);
              }
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        setGuestWsLive(false);
        if (!cancelled) {
          reconnectTimer = window.setTimeout(() => {
            backoffMs = Math.min(backoffMs * 2, 10000);
            connect();
          }, backoffMs);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [guestNimLocked, guestNim]);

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
      const data = await apiRequest<{
        message: string;
        validMinutes: number;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: forgotEmail },
      });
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
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: { token: resetToken, newPassword },
      });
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

  // Load guest support replies for entered NIM
  const loadGuestSupport = async (nim: string) => {
    if (!nim.trim()) return;
    try {
      const data = await apiRequest<{ messages: GuestMessage[]; unreadCount: number }>(
        `/api/support/guest?nim=${encodeURIComponent(nim.trim())}`
      );
      setGuestMessages(data.messages);
      setGuestUnread(data.unreadCount);
      setGuestNimLocked(true);
      if (data.unreadCount > 0) {
        apiRequest('/api/support/guest/read', {
          method: 'POST',
          body: { nim: nim.trim() },
        }).catch(() => {});
      }
    } catch {
      setGuestNimLocked(true);
    }
  };

  const handleSendGuestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestNim.trim() || !guestInput.trim()) return;
    const text = guestInput.trim();
    setGuestInput('');
    try {
      const data = await apiRequest<{ message: GuestMessage; statusNotice: string }>(
        '/api/support/guest',
        {
          method: 'POST',
          body: { nim: guestNim.trim(), message: text },
        }
      );
      setGuestMessages((prev) =>
        prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
      );
      setGuestNotice(data.statusNotice);
      setGuestNimLocked(true);
    } catch (err) {
      setGuestNotice(err instanceof Error ? err.message : 'Could not send message.');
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
            onClick={() => setSupportOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] border border-[var(--border-subtle)] rounded-xl transition-colors whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[var(--brand-text)]" />
            <span>Contact Support (Tamu)</span>
            {guestUnread > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[var(--brand-action)] text-white font-mono-tabular text-[10px]">
                {guestUnread}
              </span>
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
                <span className="font-mono-tabular text-[var(--text-ink-2)]">elena.rostova@alder.ac.id</span> and NIM{' '}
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
                  onClick={() => setIdentifier('elena.rostova@alder.ac.id')}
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
          <div className="px-4 py-3.5 bg-[#14181f] dark:bg-[#20252e] text-[#eef2f7] flex items-center justify-between border-b border-white/10">
            <div>
              <p className="text-sm font-semibold flex items-center gap-2">
                <span>LARAS Live Support</span>
                {guestWsLive && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#3dd68c]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#3dd68c]" />
                    Live
                  </span>
                )}
              </p>
              <p className="text-[11px] text-[#c3ccd8]">
                Enter your NIM to chat live with faculty support
              </p>
            </div>
            <button
              onClick={() => setSupportOpen(false)}
              aria-label="Close support chat"
              className="p-1 text-[#c3ccd8] hover:text-white rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={guestNim}
                onChange={(e) => {
                  setGuestNim(e.target.value);
                  setGuestNimLocked(false);
                }}
                placeholder="Enter your NIM (e.g. 230610042)"
                className="flex-1 px-3 py-1.5 text-sm font-mono-tabular bg-[var(--bg-surface)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
              <button
                type="button"
                onClick={() => loadGuestSupport(guestNim)}
                className="px-3 py-1.5 text-xs font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-3)] text-[var(--text-ink)] border border-[var(--border-strong)] rounded-lg whitespace-nowrap"
              >
                Connect
              </button>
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
                {guestNimLocked
                  ? 'Connected live. Send a message below and a lecturer will reply here in real time.'
                  : 'Enter your NIM and write your question below (for example: password reset or roster activation).'}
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
            {guestNotice && (
              <p className="text-[11px] text-[var(--semantic-success)] text-center">{guestNotice}</p>
            )}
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
              placeholder="Write your message..."
              className="flex-1 px-3 py-2 text-xs bg-[var(--bg-surface)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] border border-[var(--border-strong)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
            <button
              type="submit"
              disabled={!guestNim.trim() || !guestInput.trim()}
              aria-label="Send support message"
              className="p-2 btn-brand disabled:opacity-40 rounded-lg"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
