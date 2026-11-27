import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Download,
  Eye,
  HelpCircle,
  KeyRound,
  MailCheck,
  MessageSquare,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Sun,
  Ticket,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useTheme } from '../context/ThemeContext';
import { useT } from '../i18n';
import { LanguageCode } from '../types/lms';
import {
  AdminAccessEntry,
  ApiError,
  AuditEntry,
  InAppReportCategory,
  ReporterTicketDTO,
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
} from '../data/api';
import {
  PIPELINE_LABEL_MAP,
  REPORT_CATEGORY_OPTIONS,
} from '../shared/adminCrm';
import { formatAdminAccessEntryTitle } from '../shared/impersonation';
import { downloadTextFile } from '../utils/formatters';
import { LanguageSwitcher } from './LanguageSwitcher';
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
  const t = useT();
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

          {/* Interface Language (client-side UI locale, separate from instruction language) */}
          <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-md">
              <p className="text-xs font-semibold text-[var(--text-ink)]">
                {t('language.settings.title')}
              </p>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 leading-relaxed">
                {t('language.settings.description')}
              </p>
            </div>
            <LanguageSwitcher variant="full" id="settings-interface-language" />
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
  const { role, navigate, setTourOpen, pushToast } = useLMS();
  const availableCategories = REPORT_CATEGORY_OPTIONS.filter(
    (opt) => !opt.lecturerOnly || role === 'dosen'
  );
  const [category, setCategory] = useState<InAppReportCategory>('masalah_teknis');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const [tickets, setTickets] = useState<ReporterTicketDTO[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(role !== 'admin');
  const [ticketsError, setTicketsError] = useState<ApiError | null>(null);
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<ReporterTicketDTO | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);

  const loadMyTickets = useCallback(async () => {
    if (role === 'admin') return;
    setTicketsLoading(true);
    setTicketsError(null);
    try {
      const res = unwrapResult(await api.support.listMyTickets());
      setTickets(res.tickets);
    } catch (err) {
      setTicketsError(toApiError(err));
    } finally {
      setTicketsLoading(false);
    }
  }, [role]);

  useEffect(() => {
    if (role !== 'admin') {
      void loadMyTickets();
    }
  }, [loadMyTickets, role]);

  const loadTicketDetail = useCallback(async (ref: string) => {
    setSelectedRef(ref);
    setDetailLoading(true);
    try {
      const res = unwrapResult(await api.support.getMyTicket(ref));
      setSelectedTicket(res.ticket);
    } catch (err) {
      pushToast(toApiError(err).message || 'Gagal memuat detail tiket.', 'error');
    } finally {
      setDetailLoading(false);
    }
  }, [pushToast]);

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setBusy(true);
    try {
      const res = unwrapResult(
        await api.support.submitReport(
          { category, subject: subject.trim(), message: message.trim() },
          generateRequestId()
        )
      );
      setSubject('');
      setMessage('');
      pushToast(`Laporan dikirim (${res.ticket.ref})`, 'success');
      await loadMyTickets();
      setSelectedRef(res.ticket.ref);
      setSelectedTicket(res.ticket);
    } catch (err) {
      pushToast(toApiError(err).message || 'Gagal mengirim laporan.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReplyTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setReplyBusy(true);
    try {
      const res = unwrapResult(
        await api.support.replyMyTicket(
          selectedTicket.ref,
          replyText.trim(),
          generateRequestId()
        )
      );
      setSelectedTicket(res.ticket);
      setReplyText('');
      pushToast('Balasan ditambahkan ke tiket Anda', 'success');
      await loadMyTickets();
    } catch (err) {
      pushToast(toApiError(err).message || 'Gagal mengirim balasan.', 'error');
    } finally {
      setReplyBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            Bantuan & Tiket Dukungan
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">
            Bantuan & Laporkan Masalah
          </h1>
        </div>
        {role !== 'admin' && (
          <button
            type="button"
            onClick={() => setTourOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <Compass className="w-3.5 h-3.5 text-[var(--brand-text)]" />
            Putar Ulang Tur Pengenalan
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-1.5">
          <p className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-[var(--brand-text)]" />
            Koneksi terputus saat Kelas Langsung?
          </p>
          <p className="text-[var(--text-ink-2)] leading-relaxed">
            Setiap jawaban tersimpan otomatis di perangkat dan dipulihkan saat Anda membuka ulang tab atau tersambung kembali.
          </p>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-1.5">
          <p className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-[var(--brand-text)]" />
            Perlu reset kata sandi?
          </p>
          <p className="text-[var(--text-ink-2)] leading-relaxed">
            Gunakan &ldquo;Lupa kata sandi&rdquo; di halaman masuk, atau hubungi administrator melalui Bantuan Tamu untuk tautan reset berbasis NIM.
          </p>
        </div>
      </div>

      {role === 'admin' ? (
        <section className="bento-card p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              Kelola tiket pengguna di Papan Dukungan Admin
            </h2>
            <p className="text-xs text-[var(--text-ink-2)]">
              Anda masuk sebagai administrator. Gunakan Papan Dukungan untuk menanggapi laporan dosen dan mahasiswa.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate({ view: 'dukungan' })}
            className="btn-brand px-4 py-2 rounded-xl text-xs font-semibold"
          >
            Buka Papan Dukungan
          </button>
        </section>
      ) : (
        <>
          <form
            onSubmit={handleReport}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-6 space-y-4"
          >
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Laporkan masalah</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  Kategori
                </label>
                <select
                  aria-label="Kategori laporan"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as InAppReportCategory)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] text-[var(--text-ink)]"
                >
                  {availableCategories.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  Subjek
                </label>
                <input
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ringkas kendala yang dialami"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                Detail masalah
              </label>
              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Sertakan kode kelas, aktivitas, atau langkah untuk mereproduksi kendala..."
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)]"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="btn-brand inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {busy ? 'Mengirim...' : 'Kirim laporan'}
              </button>
            </div>
          </form>

          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                <Ticket className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                Tiket saya
              </h2>
              <button
                type="button"
                onClick={() => void loadMyTickets()}
                disabled={ticketsLoading}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${ticketsLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Muat ulang
              </button>
            </div>

            {ticketsLoading && tickets.length === 0 ? (
              <LoadingSkeleton variant="list" count={3} label="Memuat daftar tiket Anda..." />
            ) : ticketsError && tickets.length === 0 ? (
              <ErrorState
                error={ticketsError}
                contextLabel="tiket saya"
                onRetry={() => void loadMyTickets()}
              />
            ) : tickets.length === 0 ? (
              <EmptyState
                compact
                icon={Ticket}
                title="Belum ada tiket laporan"
                description="Laporan yang Anda kirimkan melalui formulir di atas akan muncul beserta status penanganannya di sini."
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
                  {tickets.map((t) => {
                    const active = selectedRef === t.ref;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void loadTicketDetail(t.ref)}
                        className={`w-full p-3.5 text-left transition-colors space-y-1 ${
                          active
                            ? 'bg-[var(--brand-tint-soft)]'
                            : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[var(--brand-text)]">
                            {t.ref}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              t.pipelineStatus === 'selesai'
                                ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                : 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]'
                            }`}
                          >
                            {PIPELINE_LABEL_MAP[t.pipelineStatus]}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                          {t.subject || 'Laporan masalah'}
                        </p>
                        <p className="text-[11px] text-[var(--text-ink-3)] font-mono">
                          Diperbarui{' '}
                          {new Date(t.updatedAt).toLocaleString('id-ID', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="border border-[var(--border-subtle)] rounded-xl p-4 space-y-3 bg-[var(--bg-surface-2)]/40">
                  {!selectedRef ? (
                    <p className="text-xs text-[var(--text-ink-3)] py-6 text-center">
                      Pilih tiket di sebelah kiri untuk membaca balasan tim dukungan.
                    </p>
                  ) : detailLoading && !selectedTicket ? (
                    <LoadingSkeleton variant="list" count={2} label="Memuat percakapan tiket..." />
                  ) : selectedTicket ? (
                    <>
                      <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] font-bold text-[var(--brand-text)]">
                            {selectedTicket.ref}
                          </p>
                          <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                            {selectedTicket.subject || 'Laporan masalah'}
                          </h3>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-semibold text-[var(--text-ink-2)] shrink-0">
                          {PIPELINE_LABEL_MAP[selectedTicket.pipelineStatus]}
                        </span>
                      </div>

                      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                        {(selectedTicket.messages ?? []).map((msg) => (
                          <div
                            key={msg.id}
                            className={`rounded-xl p-3 text-xs space-y-1 border ${
                              msg.sender === 'support'
                                ? 'bg-[var(--brand-tint-soft)] border-[var(--brand-action)]/25'
                                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[var(--text-ink)] flex items-center gap-1">
                                <MessageSquare className="w-3 h-3 text-[var(--brand-text)]" aria-hidden="true" />
                                {msg.sender === 'support' ? `${msg.senderName} (Dukungan)` : msg.senderName}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--text-ink-3)]">
                                {new Date(msg.createdAt).toLocaleString('id-ID', {
                                  day: 'numeric',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <p className="text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                              {msg.body}
                            </p>
                          </div>
                        ))}
                      </div>

                      {selectedTicket.pipelineStatus === 'selesai' ? (
                        <p className="text-[11px] text-[var(--text-ink-3)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-3 py-2">
                          Tiket ini telah diselesaikan dan ditutup. Buat laporan baru jika membutuhkan bantuan tambahan.
                        </p>
                      ) : (
                        <form onSubmit={handleReplyTicket} className="space-y-2">
                          <textarea
                            rows={2}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Tulis balasan tambahan untuk admin..."
                            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                          />
                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={replyBusy || !replyText.trim()}
                              className="btn-brand inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" aria-hidden="true" />
                              {replyBusy ? 'Mengirim...' : 'Kirim balasan'}
                            </button>
                          </div>
                        </form>
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </section>
        </>
      )}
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
      pushToast(err instanceof Error ? err.message : 'Gagal memuat log audit.', 'error');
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
    pushToast('Log audit diekspor ke JSON', 'success');
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            Akuntabilitas & Kepatuhan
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
            <option value="all">Semua kategori</option>
            <option value="auth">Akun & Autentikasi</option>
            <option value="roster">Roster & Reset</option>
            <option value="grades">Nilai & Penyesuaian</option>
            <option value="ai">AI & Pengaturan</option>
            <option value="support">Dukungan & Laporan</option>
            <option value="live_class">Kelas Langsung</option>
            <option value="admin">Operasi Admin</option>
            <option value="impersonation">Penyamaran (Impersonation)</option>
          </select>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat ulang
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="btn-brand inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </header>

      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-4">
            <LoadingSkeleton variant="list" count={5} label="Memuat catatan audit..." />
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
            <table className="w-full text-left text-xs min-w-[720px]">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">Waktu</th>
                  <th className="py-3 px-4 font-medium">Kategori</th>
                  <th className="py-3 px-4 font-medium">Aktor</th>
                  <th className="py-3 px-4 font-medium">Aksi & Target</th>
                  <th className="py-3 px-4 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {visibleLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--bg-surface-2)]/70">
                    <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-ink-3)] whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString('id-ID', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] font-mono text-[10px] uppercase">
                        {log.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium text-[var(--text-ink)]">{log.actorName}</p>
                      {log.actedByAdminName && (
                        <span className="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[10px] font-medium">
                          oleh admin: {log.actedByAdminName}
                        </span>
                      )}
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
