import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Download,
  Eye,
  HelpCircle,
  KeyRound,
  MailCheck,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useTheme } from '../context/ThemeContext';
import { LanguageCode } from '../types/lms';
import {
  AdminAccessEntry,
  ApiError,
  AuditEntry,
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
} from '../data/api';
import { formatAdminAccessEntryTitle } from '../shared/impersonation';
import { downloadTextFile } from '../utils/formatters';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from './states';

// ==========================================
// 1. USER SETTINGS VIEW
// ==========================================
export const UserSettingsView: React.FC<{
  activeSection?: 'profile' | 'security' | 'sessions';
}> = ({ activeSection = 'profile' }) => {
  const {
    authUser,
    sessionExpiresAt,
    updateUserSettings,
    resendEmailVerification,
    changePassword,
    navigate,
    pushToast,
  } = useLMS();
  const { theme, setTheme } = useTheme();
  const [name, setName] = useState(authUser?.name ?? '');
  const [language, setLanguage] = useState<LanguageCode>(authUser?.language ?? 'en');
  const [recoveryEmail, setRecoveryEmail] = useState(authUser?.recoveryEmail ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [sendingVerify, setSendingVerify] = useState<'primary_email' | 'recovery_email' | null>(null);
  const [adminAccessEntries, setAdminAccessEntries] = useState<AdminAccessEntry[]>([]);
  const [adminAccessLoading, setAdminAccessLoading] = useState(false);
  const [adminAccessError, setAdminAccessError] = useState<ApiError | null>(null);

  const loadAdminAccess = useCallback(async () => {
    if (!authUser || authUser.role === 'admin') return;
    setAdminAccessLoading(true);
    setAdminAccessError(null);
    try {
      const data = unwrapResult(await api.auth.getAdminAccessHistory());
      setAdminAccessEntries(data.entries);
    } catch (err) {
      setAdminAccessError(toApiError(err));
    } finally {
      setAdminAccessLoading(false);
    }
  }, [authUser]);

  useEffect(() => {
    if (activeSection === 'security' && authUser && authUser.role !== 'admin') {
      void loadAdminAccess();
    }
  }, [activeSection, authUser, loadAdminAccess]);

  if (!authUser) return null;

  const sections: { id: 'profile' | 'security' | 'sessions'; label: string }[] = [
    { id: 'profile', label: 'Profile & Language' },
    { id: 'security', label: 'Password & Security' },
    { id: 'sessions', label: 'Active Session' },
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateUserSettings({ name, language, recoveryEmail });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSendVerify = async (purpose: 'primary_email' | 'recovery_email') => {
    setSendingVerify(purpose);
    try {
      await resendEmailVerification(purpose);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not send verification link.', 'error');
    } finally {
      setSendingVerify(null);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      pushToast('New password must be at least 8 characters.', 'error');
      return;
    }
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not change password.', 'error');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-4 pb-10 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)] tracking-tight">Settings</h1>
          <p className="text-xs font-medium text-[var(--text-ink-3)] mt-1">
            {authUser.email}
            {authUser.nim ? ` · NIM ${authUser.nim}` : ''} ·{' '}
            {authUser.role === 'admin'
              ? 'Administrator'
              : authUser.role === 'dosen'
              ? 'Lecturer'
              : 'Student'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Settings sections"
          className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[var(--bg-surface)] shadow-[0_8px_24px_rgba(15,23,42,0.06)]"
        >
          {sections.map((tab) => {
            const selected = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => navigate({ view: 'settings', section: tab.id })}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  selected
                    ? 'bg-[var(--brand-action)] text-white shadow-[0_4px_12px_rgba(179,38,30,0.25)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Profile & Language */}
      {activeSection === 'profile' && (
        <form onSubmit={handleSaveProfile} className="bento-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--border-subtle)]">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                Profile & Instruction Language
              </h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                Update how your name appears in courses and choose your preferred instruction language.
              </p>
            </div>
            {authUser.emailVerified ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-success)]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Email Verified
              </span>
            ) : (
              <button
                type="button"
                disabled={sendingVerify === 'primary_email'}
                onClick={() => void handleSendVerify('primary_email')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] hover:bg-[var(--semantic-warning-tint)] disabled:opacity-50 transition-colors"
              >
                <MailCheck className="w-3.5 h-3.5" />
                {sendingVerify === 'primary_email' ? 'Sending…' : 'Send Verification Link'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                Display name
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                Preferred instruction language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              >
                <option value="id">Bahasa Indonesia (ID)</option>
                <option value="en">English (EN)</option>
                <option value="de">Deutsch (DE)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-medium text-[var(--text-ink-2)]">
                Recovery email (must be verified by link before password resets)
              </label>
              {authUser.recoveryEmail &&
                (authUser.recoveryEmailVerified ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--semantic-success)]">
                    <CheckCircle2 className="w-3 h-3" />
                    Verified
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={sendingVerify === 'recovery_email'}
                    onClick={() => void handleSendVerify('recovery_email')}
                    className="text-[11px] font-semibold text-[var(--semantic-warning)] hover:opacity-80 disabled:opacity-50"
                  >
                    {sendingVerify === 'recovery_email'
                      ? 'Sending link…'
                      : 'Pending verification · Resend link'}
                  </button>
                ))}
            </div>
            <input
              type="email"
              value={recoveryEmail}
              onChange={(e) => setRecoveryEmail(e.target.value)}
              placeholder="you@laraslernen.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-ink)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
            />
          </div>

          {/* Workspace Appearance (System / Light / Dark) */}
          <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--text-ink)]">Appearance</p>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                Choose System, Light (default), or Dark theme per device across all open tabs.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setTheme('system')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  theme === 'system'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs border border-[var(--border-subtle)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>System</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  theme === 'light'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs border border-[var(--border-subtle)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  theme === 'dark'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs border border-[var(--border-subtle)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Dark</span>
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold btn-brand transition-colors disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </form>
      )}

      {/* Security: Change Password + Akses admin */}
      {activeSection === 'security' && (
        <div className="space-y-6">
          <form onSubmit={handlePasswordSubmit} className="bento-card p-6 space-y-5">
            <div className="flex items-center gap-2 pb-4 border-b border-[var(--border-subtle)]">
              <KeyRound className="w-4 h-4 text-[var(--brand-text)]" />
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">Change Password</h2>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  Choose a strong password with at least 8 characters.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                  Current password
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                  New password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-full text-xs font-semibold bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] hover:bg-[var(--control-dark-hover)] transition-colors"
              >
                Update Password
              </button>
            </div>
          </form>

          {authUser.role !== 'admin' && (
            <section className="bento-card p-6 space-y-4" aria-labelledby="admin-access-heading">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  <div>
                    <h2 id="admin-access-heading" className="text-sm font-semibold text-[var(--text-ink)]">
                      Akses admin
                    </h2>
                    <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                      Catatan transparan setiap kali administrator mengakses atau mengubah kredensial akun Anda.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAdminAccess()}
                  disabled={adminAccessLoading}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${adminAccessLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Muat Ulang</span>
                </button>
              </div>

              {adminAccessLoading && adminAccessEntries.length === 0 ? (
                <LoadingSkeleton variant="list" count={3} label="Memuat riwayat akses admin..." />
              ) : adminAccessError && adminAccessEntries.length === 0 ? (
                <ErrorState
                  error={adminAccessError}
                  contextLabel="riwayat akses admin"
                  onRetry={() => void loadAdminAccess()}
                />
              ) : adminAccessEntries.length === 0 ? (
                <EmptyState
                  compact
                  icon={Shield}
                  title="Belum ada akses administrator"
                  description="Belum ada catatan akses administrator atau perubahan kredensial pada akun Anda."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] overflow-hidden">
                  {adminAccessEntries.map((entry) => {
                    const isFull = entry.mode === 'full';
                    const isView = entry.mode === 'view';
                    const title = formatAdminAccessEntryTitle(entry);
                    const formattedTime = Number.isNaN(Date.parse(entry.timestamp))
                      ? entry.timestamp
                      : new Date(entry.timestamp).toLocaleString('id-ID', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                    return (
                      <div
                        key={entry.id}
                        className="p-4 bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]/50 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--text-ink)]">{title}</span>
                            {isFull && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]">
                                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                                Kendali penuh
                              </span>
                            )}
                            {isView && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                                <Eye className="w-3 h-3" aria-hidden="true" />
                                Mode Lihat
                              </span>
                            )}
                            {entry.revertedAt && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                                Dipulihkan
                              </span>
                            )}
                          </div>
                          <p className="text-[var(--text-ink-2)]">
                            Oleh administrator: <strong className="font-medium">{entry.adminName}</strong>
                          </p>
                          {entry.reason && (
                            <p className="text-[var(--text-ink-3)] leading-relaxed">
                              Alasan: {entry.reason}
                            </p>
                          )}
                        </div>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-ink-3)] whitespace-nowrap shrink-0">
                          {formattedTime}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Session Info */}
      {activeSection === 'sessions' && (
        <section className="bento-card p-6 text-xs text-[var(--text-ink-2)] space-y-2.5">
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">Active Session</h2>
          <p className="leading-relaxed">
            Long-lived 1-year session renews silently on activity and syncs sign-in and sign-out
            across open browser tabs.
          </p>
          {sessionExpiresAt && (
            <p className="font-mono-tabular text-[var(--text-ink-3)] pt-1">
              Current expiry:{' '}
              {new Date(sessionExpiresAt).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </p>
          )}
        </section>
      )}
    </div>
  );
};

// ==========================================
// 2. HELP & PROBLEM REPORT VIEW
// ==========================================
export const HelpReportView: React.FC = () => {
  const { role, setTourOpen, pushToast } = useLMS();
  const [category, setCategory] = useState('Live Class');
  const [summary, setSummary] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;
    setBusy(true);
    try {
      unwrapResult(
        await api.support.reportProblem({ category, summary, details }, generateRequestId())
      );
      setSummary('');
      setDetails('');
      pushToast('Problem report submitted to course support', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not submit report.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            Support & Guidance
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">
            Help & Problem Report
          </h1>
        </div>
        {role !== 'admin' && (
          <button
            type="button"
            onClick={() => setTourOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <Compass className="w-3.5 h-3.5 text-[var(--brand-text)]" />
            Replay Welcome Tour
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-1.5">
          <p className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-[var(--brand-text)]" />
            Lost connection during a Live Class?
          </p>
          <p className="text-[var(--text-ink-2)] leading-relaxed">
            Every answer autosaves locally and recovers automatically when you reopen the tab or reconnect.
          </p>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-1.5">
          <p className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-[var(--brand-text)]" />
            Need a password reset?
          </p>
          <p className="text-[var(--text-ink-2)] leading-relaxed">
            Use &ldquo;Forgot password&rdquo; on the sign-in screen for a 30-minute link, or contact an administrator via Bantuan Tamu for a one-time NIM reset link.
          </p>
        </div>
      </div>

      <form onSubmit={handleReport} className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Report a Problem</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Area</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)]"
            >
              <option value="Live Class">Live Class</option>
              <option value="Assignments (Tugas)">Assignments (Tugas)</option>
              <option value="Grades & Feedback">Grades & Feedback</option>
              <option value="Account & Access">Account & Access</option>
              <option value="AI Assistant">AI Assistant</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Short summary</label>
            <input
              required
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Briefly describe what went wrong"
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Details</label>
          <textarea
            rows={4}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Include course code, activity name, or steps to reproduce..."
            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {busy ? 'Submitting...' : 'Submit Report'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ==========================================
// 3. ADMIN GLOBAL AUDIT LOGS VIEW
// ==========================================
export const AuditLogsView: React.FC = () => {
  const { role, navigate, pushToast } = useLMS();
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [catFilter, setCatFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown | null>(null);

  const loadLogs = async () => {
    if (role !== 'admin') return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = unwrapResult(await api.audit.list());
      setLogs(data.logs);
    } catch (err) {
      setLoadError(err);
      pushToast(err instanceof Error ? err.message : 'Could not load audit logs.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (role !== 'admin') {
      setLoading(false);
      return;
    }
    void loadLogs();
  }, [role]);

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const visibleLogs = logs.filter((l) => catFilter === 'all' || l.category === catFilter);

  const handleExport = () => {
    downloadTextFile('larasv2_audit_logs.json', JSON.stringify(visibleLogs, null, 2), 'application/json');
    pushToast('Exported audit logs JSON', 'success');
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            Accountability & Compliance
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1 flex items-center gap-2">
            <Shield className="w-6 h-6 text-[var(--brand-text)]" />
            Log Audit Global
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            aria-label="Filter kategori log audit"
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
          >
            <option value="all">All categories</option>
            <option value="auth">Accounts & Auth</option>
            <option value="roster">Roster & Resets</option>
            <option value="grades">Grades & Overrides</option>
            <option value="ai">AI Tools & Settings</option>
            <option value="support">Support & Reports</option>
            <option value="live_class">Live Classes</option>
            <option value="admin">Admin Operations</option>
          </select>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)]"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </header>

      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-4">
            <LoadingSkeleton variant="list" count={5} label="Loading audit events..." />
          </div>
        ) : loadError && logs.length === 0 ? (
          <div className="p-4">
            <ErrorState
              error={loadError}
              contextLabel="log audit global"
              onRetry={() => void loadLogs()}
            />
          </div>
        ) : visibleLogs.length === 0 ? (
          <div className="p-4">
            <EmptyState
              compact
              icon={Shield}
              title="Belum ada catatan audit"
              description="Tidak ada aktivitas yang cocok dengan filter kategori saat ini."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">Time</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium">Actor</th>
                  <th className="py-3 px-4 font-medium">Action & Target</th>
                  <th className="py-3 px-4 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {visibleLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--bg-surface-2)]/70">
                    <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-ink-3)] whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] font-mono text-[10px] uppercase">
                        {log.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-medium text-[var(--text-ink)]">
                      {log.actorName}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[var(--text-ink)]">{log.action}</p>
                      <p className="text-[var(--text-ink-3)]">{log.target}</p>
                    </td>
                    <td className="py-3 px-4 text-[var(--text-ink-2)]">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
