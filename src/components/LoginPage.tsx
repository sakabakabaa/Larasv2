import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  MessageSquare,
  Send,
  Shield,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { apiRequest } from '../utils/apiClient';
import { UserRole } from '../types/lms';

interface LoginPageProps {
  initialResetToken?: string;
}

interface GuestMessage {
  id: string;
  sender: 'guest' | 'lecturer';
  senderName: string;
  body: string;
  createdAt: string;
}

export const LoginPage: React.FC<LoginPageProps> = ({ initialResetToken }) => {
  const { workspaceClaimed, login, bootstrapWorkspace, navigate, pushToast } = useLMS();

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
  const [forgotInfo, setForgotInfo] = useState<{ message: string; demoResetToken?: string } | null>(
    null
  );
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
        demoResetToken?: string;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: forgotEmail },
      });
      setForgotInfo(data);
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
      setGuestMessages((prev) => [...prev, data.message]);
      setGuestNotice(data.statusNotice);
      setGuestNimLocked(true);
    } catch (err) {
      setGuestNotice(err instanceof Error ? err.message : 'Could not send message.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex flex-col justify-between">
      {/* Compact Header */}
      <header className="px-6 py-4 flex items-center justify-between max-w-5xl w-full mx-auto">
        <button
          onClick={() => navigate({ view: 'landing' })}
          className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Alder</span>
        </button>

        <button
          onClick={() => setSupportOpen(true)}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg transition-colors"
        >
          <MessageSquare className="w-3.5 h-3.5 text-indigo-700" />
          <span>Contact Support (Tamu)</span>
          {guestUnread > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-indigo-700 text-white font-mono-tabular text-[10px]">
              {guestUnread}
            </span>
          )}
        </button>
      </header>

      {/* Main Card */}
      <main className="flex-1 flex items-center justify-center px-5 py-8">
        <div className="w-full max-w-md bg-white border border-gray-200 rounded-xl p-7 space-y-6">
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-gray-900">
              {!workspaceClaimed && mode === 'login'
                ? 'Set Up Your Alder Workspace'
                : mode === 'forgot'
                ? 'Reset Your Password'
                : mode === 'reset'
                ? 'Choose a New Password'
                : 'Sign in to Alder'}
            </h1>
            <p className="text-sm text-gray-500">
              {!workspaceClaimed && mode === 'login'
                ? 'Choose a password to activate your faculty (Dosen) and student (Mahasiswa) accounts.'
                : mode === 'forgot'
                ? 'Enter your university email or NIM to receive a 30-minute reset link.'
                : mode === 'reset'
                ? 'Enter your reset token and set a new password (min 8 characters).'
                : 'Sign in with your university email or NIM. Sessions stay active for 1 year across tabs.'}
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3.5 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* FIRST-RUN ATOMIC WORKSPACE CLAIM (when no env password configured yet) */}
          {!workspaceClaimed && mode === 'login' ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-gray-700">Enter first as</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBootstrapRole('dosen')}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      bootstrapRole === 'dosen'
                        ? 'bg-indigo-50 border-indigo-600 text-indigo-950'
                        : 'bg-[#F8F9FA] border-gray-200 text-gray-700'
                    }`}
                  >
                    <p className="text-sm font-semibold">Dosen (Lecturer)</p>
                    <p className="text-xs text-gray-500 mt-0.5">Dr. Elena Rostova</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBootstrapRole('mahasiswa')}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      bootstrapRole === 'mahasiswa'
                        ? 'bg-indigo-50 border-indigo-600 text-indigo-950'
                        : 'bg-[#F8F9FA] border-gray-200 text-gray-700'
                    }`}
                  >
                    <p className="text-sm font-semibold">Mahasiswa</p>
                    <p className="text-xs text-gray-500 mt-0.5">Maya Chen · 230610042</p>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="setup-pw" className="block text-xs font-medium text-gray-700">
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
                  className="w-full px-3.5 py-2.5 text-sm text-gray-900 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-indigo-700 hover:bg-indigo-800 disabled:bg-gray-300 text-white text-sm font-medium rounded-lg transition-colors"
              >
                {submitting ? 'Setting up…' : 'Set Password & Sign In'}
              </button>

              <p className="text-xs text-gray-500 leading-relaxed">
                This password is hashed with scrypt on the server and unlocks both seeded accounts (
                <span className="font-mono-tabular">elena.rostova@alder.ac.id</span> and NIM{' '}
                <span className="font-mono-tabular">230610042</span>) so you can sign out and test
                both roles anytime.
              </p>
            </form>
          ) : mode === 'login' ? (
            <form onSubmit={handleSignIn} className="space-y-4">
              {/* Quick account fill helpers (email/NIM only, never passwords) */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-gray-500">Account:</span>
                <button
                  type="button"
                  onClick={() => setIdentifier('elena.rostova@alder.ac.id')}
                  className="px-2.5 py-1 rounded-md bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium"
                >
                  Dosen (Dr. Elena)
                </button>
                <button
                  type="button"
                  onClick={() => setIdentifier('230610042')}
                  className="px-2.5 py-1 rounded-md bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium"
                >
                  Mahasiswa (NIM 230610042)
                </button>
                <button
                  type="button"
                  onClick={() => setIdentifier('230610048')}
                  className="px-2.5 py-1 rounded-md bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium"
                >
                  First-Login Student (230610048)
                </button>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-id" className="block text-xs font-medium text-gray-700">
                  Email or NIM
                </label>
                <input
                  id="login-id"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="elena.rostova@alder.ac.id or 230610042"
                  className="w-full px-3.5 py-2.5 text-sm text-gray-900 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="login-pw" className="block text-xs font-medium text-gray-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setForgotInfo(null);
                      setMode('forgot');
                    }}
                    className="text-xs font-medium text-indigo-700 hover:text-indigo-900"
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
                  className="w-full px-3.5 py-2.5 text-sm text-gray-900 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-indigo-700 hover:bg-indigo-800 disabled:bg-gray-300 text-white text-sm font-medium rounded-lg transition-colors"
              >
                {submitting ? 'Signing in…' : 'Sign In'}
              </button>

              <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
                <span className="inline-flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-gray-400" />
                  Rate-limited & synced across tabs
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('reset');
                  }}
                  className="text-indigo-700 hover:text-indigo-900 font-medium"
                >
                  Have a reset token?
                </button>
              </div>
            </form>
          ) : mode === 'forgot' ? (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="forgot-email" className="block text-xs font-medium text-gray-700">
                  University email or NIM
                </label>
                <input
                  id="forgot-email"
                  type="text"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="maya.chen@alder.ac.id"
                  className="w-full px-3.5 py-2.5 text-sm text-gray-900 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-medium rounded-lg"
              >
                Send 30-Minute Reset Link
              </button>

              {forgotInfo && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2 text-xs text-emerald-900">
                  <p className="flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {forgotInfo.message}
                  </p>
                  {forgotInfo.demoResetToken && (
                    <button
                      type="button"
                      onClick={() => {
                        setResetToken(forgotInfo.demoResetToken!);
                        setMode('reset');
                      }}
                      className="inline-flex items-center gap-1.5 font-medium text-indigo-700 underline"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Open generated reset link now
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-center text-xs font-medium text-gray-600 hover:text-gray-900"
              >
                Back to sign in
              </button>
            </form>
          ) : (
            <form onSubmit={handleResetSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="reset-tok" className="block text-xs font-medium text-gray-700">
                  Reset Token (valid 30 minutes)
                </label>
                <input
                  id="reset-tok"
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs font-mono-tabular text-gray-900 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="reset-pw" className="block text-xs font-medium text-gray-700">
                  New Password (min 8 characters)
                </label>
                <input
                  id="reset-pw"
                  type="password"
                  minLength={8}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm text-gray-900 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-medium rounded-lg"
              >
                Update Password
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-center text-xs font-medium text-gray-600 hover:text-gray-900"
              >
                Back to sign in
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="py-4 text-center text-xs text-gray-400">
        Tamu (Guests) can reach faculty support via the Support button above.
      </footer>

      {/* =========================================
          GUEST SUPPORT CHAT POPUP (Section 10)
          Unknown NIMs get identical UI; nothing stored on server!
          ========================================= */}
      {supportOpen && (
        <div
          className="fixed bottom-5 right-5 z-50 w-[360px] max-w-[calc(100vw-2rem)] bg-white border border-gray-200 rounded-xl shadow-xl flex flex-col overflow-hidden"
          role="dialog"
          aria-label="Guest Support Chat"
        >
          <div className="px-4 py-3.5 bg-gray-900 text-white flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Student Support Chat</p>
              <p className="text-[11px] text-gray-300">
                Enter your NIM to message faculty support
              </p>
            </div>
            <button
              onClick={() => setSupportOpen(false)}
              aria-label="Close support chat"
              className="p-1 text-gray-300 hover:text-white rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 border-b border-gray-100 bg-[#F8F9FA]">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={guestNim}
                onChange={(e) => {
                  setGuestNim(e.target.value);
                  setGuestNimLocked(false);
                }}
                placeholder="Enter your NIM (e.g. 230610042)"
                className="flex-1 px-3 py-1.5 text-sm font-mono-tabular bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              <button
                type="button"
                onClick={() => loadGuestSupport(guestNim)}
                className="px-3 py-1.5 text-xs font-medium bg-white hover:bg-gray-100 text-gray-800 border border-gray-200 rounded-lg whitespace-nowrap"
              >
                Check Replies
              </button>
            </div>
            {guestUnread > 0 && (
              <p className="text-xs font-medium text-indigo-700">
                {guestUnread} new reply from faculty
              </p>
            )}
          </div>

          <div className="h-56 overflow-y-auto p-4 space-y-3 bg-white">
            {guestMessages.length === 0 ? (
              <p className="text-xs text-gray-500 text-center py-8">
                {guestNimLocked
                  ? 'No replies yet. Send a message below and a lecturer will respond here.'
                  : 'Enter your NIM and write your question below (for example: password reset or roster activation).'}
              </p>
            ) : (
              guestMessages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3 rounded-lg text-xs space-y-1 ${
                    m.sender === 'lecturer'
                      ? 'bg-indigo-50 border border-indigo-100 text-indigo-950 mr-4'
                      : 'bg-[#F8F9FA] border border-gray-200 text-gray-800 ml-4'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-gray-500">
                    <span className="font-semibold text-gray-700">{m.senderName}</span>
                    <span>{m.createdAt}</span>
                  </div>
                  <p className="leading-relaxed">{m.body}</p>
                </div>
              ))
            )}
            {guestNotice && (
              <p className="text-[11px] text-emerald-700 text-center">{guestNotice}</p>
            )}
          </div>

          <form
            onSubmit={handleSendGuestMessage}
            className="p-3 border-t border-gray-200 flex items-center gap-2 bg-[#F8F9FA]"
          >
            <input
              type="text"
              value={guestInput}
              onChange={(e) => setGuestInput(e.target.value)}
              placeholder="Write your message..."
              className="flex-1 px-3 py-2 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
            <button
              type="submit"
              disabled={!guestNim.trim() || !guestInput.trim()}
              aria-label="Send support message"
              className="p-2 bg-indigo-700 hover:bg-indigo-800 disabled:bg-gray-300 text-white rounded-lg"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
