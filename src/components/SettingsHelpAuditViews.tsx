import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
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
import { useMotionPreference } from '../context/MotionContext';
import { useTheme } from '../context/ThemeContext';
import { getIntlTag, useI18n, useT } from '../i18n';
import { openLegalNotice } from './LegalNoticePage';
import { SlidingTabIndicator } from './motion';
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
import { StudentLearningProfileCard } from './profile/StudentLearningProfileCard';
import { ProfilePictureSection } from './profile/ProfilePictureSection';
import { NotificationSettingsSection } from './notifications/NotificationSettingsSection';
import { FilterButton, FilterOptionList, FilterSection, Select } from './ui/controls';
import { AdminHorizontalBarChart, AdminTimelineChart, type TimelineBucket } from './admin/AdminCharts';

// ==========================================
// 1. USER SETTINGS VIEW
// ==========================================
export const UserSettingsView: React.FC<{
  activeSection?: 'profile' | 'security' | 'sessions' | 'notifications';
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
  const { preference: motionPref, setPreference: setMotionPref } = useMotionPreference();
  const t = useT();
  const { locale } = useI18n();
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

  const sections: { id: 'profile' | 'security' | 'sessions' | 'notifications'; label: string }[] = [
    { id: 'profile', label: t('settings.tab.profile') },
    ...(authUser.role === 'mahasiswa'
      ? [{ id: 'notifications' as const, label: t('settings.tab.notifications') }]
      : []),
    { id: 'security', label: t('settings.tab.security') },
    { id: 'sessions', label: t('settings.tab.sessions') },
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateUserSettings({ name, language, recoveryEmail });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('settings.saveFailed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSendVerify = async (purpose: 'primary_email' | 'recovery_email') => {
    setSendingVerify(purpose);
    try {
      await resendEmailVerification(purpose);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('settings.verifyFailed'), 'error');
    } finally {
      setSendingVerify(null);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      pushToast(t('settings.passwordTooShort'), 'error');
      return;
    }
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('settings.passwordFailed'), 'error');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-4 pb-10 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)] tracking-tight">{t('nav.item.settings')}</h1>
          <p className="text-xs font-medium text-[var(--text-ink-3)] mt-1">
            {authUser.email}
            {authUser.nim ? ` · NIM ${authUser.nim}` : ''} ·{' '}
            {authUser.role === 'admin'
              ? t('auth.role.admin')
              : authUser.role === 'dosen'
              ? t('auth.role.lecturer')
              : t('auth.role.student')}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={t('settings.sectionsLabel')}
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
                className={`relative px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  selected
                    ? 'text-[var(--on-brand)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                {selected && (
                  <SlidingTabIndicator
                    layoutId="settings-section-tab"
                    className="rounded-xl bg-[var(--brand-action)] shadow-[0_4px_12px_rgba(179,38,30,0.25)]"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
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
                {t('settings.profile.heading')}
              </h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {t('settings.profile.description')}
              </p>
            </div>
            {authUser.emailVerified ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-success)]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('settings.emailVerified')}
              </span>
            ) : (
              <button
                type="button"
                disabled={sendingVerify === 'primary_email'}
                onClick={() => void handleSendVerify('primary_email')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] hover:bg-[var(--semantic-warning-tint)] disabled:opacity-50 transition-colors"
              >
                <MailCheck className="w-3.5 h-3.5" />
                {sendingVerify === 'primary_email' ? t('settings.sending') : t('settings.sendVerification')}
              </button>
            )}
          </div>

          <ProfilePictureSection />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                {t('settings.displayName')}
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                {t('settings.instructionLanguage')}
              </label>
              <Select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              >
                <option value="id">Bahasa Indonesia (ID)</option>
                <option value="en">English (EN)</option>
                <option value="de">Deutsch (DE)</option>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-medium text-[var(--text-ink-2)]">
                {t('settings.recoveryLabel')}
              </label>
              {authUser.recoveryEmail &&
                (authUser.recoveryEmailVerified ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--semantic-success)]">
                    <CheckCircle2 className="w-3 h-3" />
                    {t('settings.verified')}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={sendingVerify === 'recovery_email'}
                    onClick={() => void handleSendVerify('recovery_email')}
                    className="text-[11px] font-semibold text-[var(--semantic-warning)] hover:opacity-80 disabled:opacity-50"
                  >
                    {sendingVerify === 'recovery_email'
                      ? t('settings.sendingLink')
                      : t('settings.pendingResend')}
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
              <p className="text-xs font-semibold text-[var(--text-ink)]">{t('settings.appearance.title')}</p>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                {t('settings.appearance.description')}
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
              {(
                [
                  { id: 'system', label: t('settings.appearance.system'), icon: Monitor },
                  { id: 'light', label: t('theme.lightShort'), icon: Sun },
                  { id: 'dark', label: t('theme.darkShort'), icon: Moon },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'text-[var(--text-ink)]'
                        : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {active && (
                      <SlidingTabIndicator
                        layoutId="settings-theme-pill"
                        className="rounded-lg bg-[var(--bg-surface)] shadow-xs border border-[var(--border-subtle)]"
                      />
                    )}
                    <Icon className="relative z-10 w-3.5 h-3.5" />
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Motion & Reduced-Motion Accessibility Preference */}
          <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--text-ink)]">Animasi & Gerakan</p>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                Ikuti pengaturan sistem operasi atau atur preferensi gerakan antarmuka secara manual.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Preferensi animasi antarmuka"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
            >
              {(
                [
                  { id: 'system', label: 'Ikuti Sistem' },
                  { id: 'full', label: 'Aktif' },
                  { id: 'reduced', label: 'Kurangi' },
                ] as const
              ).map((opt) => {
                const active = motionPref === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setMotionPref(opt.id)}
                    className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'text-[var(--text-ink)]'
                        : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {active && (
                      <SlidingTabIndicator
                        layoutId="settings-motion-pill"
                        className="rounded-lg bg-[var(--bg-surface)] shadow-xs border border-[var(--border-subtle)]"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold btn-brand transition-colors disabled:opacity-50"
            >
              {saving ? t('common.saving') : t('settings.savePreferences')}
            </button>
          </div>
        </form>
      )}

      {activeSection === 'profile' && authUser.role === 'mahasiswa' && (
        <StudentLearningProfileCard />
      )}

      {/* Security: Change Password + Akses admin */}
      {activeSection === 'security' && (
        <div className="space-y-6">
          <form onSubmit={handlePasswordSubmit} className="bento-card p-6 space-y-5">
            <div className="flex items-center gap-2 pb-4 border-b border-[var(--border-subtle)]">
              <KeyRound className="w-4 h-4 text-[var(--brand-text)]" />
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">{t('settings.password.heading')}</h2>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  {t('settings.password.hint')}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                  {t('settings.password.current')}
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
                  {t('settings.password.new')}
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
                {t('settings.password.update')}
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
                      {t('settings.adminAccess.title')}
                    </h2>
                    <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                      {t('settings.adminAccess.description')}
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
                  <span>{t('common.reload')}</span>
                </button>
              </div>

              {adminAccessLoading && adminAccessEntries.length === 0 ? (
                <LoadingSkeleton variant="list" count={3} label={t('settings.adminAccess.loading')} />
              ) : adminAccessError && adminAccessEntries.length === 0 ? (
                <ErrorState
                  error={adminAccessError}
                  contextLabel={t('settings.adminAccess.contextLabel')}
                  onRetry={() => void loadAdminAccess()}
                />
              ) : adminAccessEntries.length === 0 ? (
                <EmptyState
                  compact
                  icon={Shield}
                  title={t('settings.adminAccess.emptyTitle')}
                  description={t('settings.adminAccess.emptyDescription')}
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] overflow-hidden">
                  {adminAccessEntries.map((entry) => {
                    const isFull = entry.mode === 'full';
                    const isView = entry.mode === 'view';
                    const title = formatAdminAccessEntryTitle(entry);
                    const formattedTime = Number.isNaN(Date.parse(entry.timestamp))
                      ? entry.timestamp
                      : new Date(entry.timestamp).toLocaleString(getIntlTag(locale), {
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
                                {t('impersonation.mode.full')}
                              </span>
                            )}
                            {isView && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                                <Eye className="w-3 h-3" aria-hidden="true" />
                                {t('impersonation.mode.view')}
                              </span>
                            )}
                            {entry.revertedAt && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                                {t('settings.adminAccess.reverted')}
                              </span>
                            )}
                          </div>
                          <p className="text-[var(--text-ink-2)]">
                            {t('settings.adminAccess.byAdmin')} <strong className="font-medium">{entry.adminName}</strong>
                          </p>
                          {entry.reason && (
                            <p className="text-[var(--text-ink-3)] leading-relaxed">
                              {t('settings.adminAccess.reason')} {entry.reason}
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

      {/* Student Notification Preferences + Email Template Preview */}
      {activeSection === 'notifications' && authUser.role === 'mahasiswa' && (
        <NotificationSettingsSection />
      )}

      {/* Session Info */}
      {activeSection === 'sessions' && (
        <section className="bento-card p-6 text-xs text-[var(--text-ink-2)] space-y-2.5">
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">{t('settings.tab.sessions')}</h2>
          <p className="leading-relaxed">
            {t('settings.session.description')}
          </p>
          {sessionExpiresAt && (
            <p className="font-mono-tabular text-[var(--text-ink-3)] pt-1">
              {t('settings.session.expiry')}{' '}
              {new Date(sessionExpiresAt).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </p>
          )}
          <div className="pt-3 mt-3 border-t border-[var(--border-subtle)] space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-ink)]">
              {locale === 'id' ? 'Privasi & Penyimpanan Peramban' : 'Privacy & Browser Storage'}
            </h3>
            <p className="leading-relaxed">
              {locale === 'id'
                ? 'LARAS hanya menggunakan cookie sesi dan penyimpanan preferensi esensial tanpa pelacak pihak ketiga. Untuk permintaan akses, perbaikan, atau penghapusan data pribadi sesuai UU PDP, hubungi administrator mata kuliah.'
                : 'LARAS uses essential session cookies and preference storage only, with no third-party trackers. To request access, correction, or deletion of your personal data under UU PDP, contact your course administrator.'}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-0.5">
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  openLegalNotice('privacy');
                }}
                className="font-semibold text-[var(--brand-text)] hover:underline"
              >
                {locale === 'id' ? 'Baca Pemberitahuan Privasi' : 'Read Privacy Notice'}
              </a>
              <span aria-hidden="true">·</span>
              <a
                href="/cookies"
                onClick={(e) => {
                  e.preventDefault();
                  openLegalNotice('cookies');
                }}
                className="font-semibold text-[var(--brand-text)] hover:underline"
              >
                {locale === 'id' ? 'Lihat Daftar Cookie & Penyimpanan' : 'View Cookie & Storage Inventory'}
              </a>
            </div>
          </div>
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
  const { t, locale } = useI18n();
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
      pushToast(toApiError(err).message || t('help.toast.detailFailed'), 'error');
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
      pushToast(t('help.toast.reportSent', { ref: res.ticket.ref }), 'success');
      await loadMyTickets();
      setSelectedRef(res.ticket.ref);
      setSelectedTicket(res.ticket);
    } catch (err) {
      pushToast(toApiError(err).message || t('help.toast.reportFailed'), 'error');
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
      pushToast(t('help.toast.replyAdded'), 'success');
      await loadMyTickets();
    } catch (err) {
      pushToast(toApiError(err).message || t('help.toast.replyFailed'), 'error');
    } finally {
      setReplyBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('help.eyebrow')}
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">
            {t('help.title')}
          </h1>
        </div>
        {role !== 'admin' && (
          <button
            type="button"
            onClick={() => setTourOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <Compass className="w-3.5 h-3.5 text-[var(--brand-text)]" />
            {t('help.replayTour')}
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-1.5">
          <p className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-[var(--brand-text)]" />
            {t('help.faq.offlineTitle')}
          </p>
          <p className="text-[var(--text-ink-2)] leading-relaxed">
            {t('help.faq.offlineBody')}
          </p>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-1.5">
          <p className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-[var(--brand-text)]" />
            {t('help.faq.resetTitle')}
          </p>
          <p className="text-[var(--text-ink-2)] leading-relaxed">
            {t('help.faq.resetBody')}
          </p>
        </div>
      </div>

      {role === 'admin' ? (
        <section className="bento-card p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('help.admin.title')}
            </h2>
            <p className="text-xs text-[var(--text-ink-2)]">
              {t('help.admin.body')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate({ view: 'dukungan' })}
            className="btn-brand px-4 py-2 rounded-xl text-xs font-semibold"
          >
            {t('help.admin.open')}
          </button>
        </section>
      ) : (
        <>
          <form
            onSubmit={handleReport}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-6 space-y-4"
          >
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">{t('help.report.heading')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('help.report.category')}
                </label>
                <Select
                  aria-label={t('help.report.categoryAria')}
                  value={category}
                  onChange={(e) => setCategory(e.target.value as InAppReportCategory)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] text-[var(--text-ink)]"
                >
                  {availableCategories.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('help.report.subject')}
                </label>
                <input
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={t('help.report.subjectPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                {t('help.report.detail')}
              </label>
              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t('help.report.detailPlaceholder')}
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
                {busy ? t('common.sending') : t('help.report.submit')}
              </button>
            </div>
          </form>

          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                <Ticket className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                {t('help.tickets.heading')}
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
                {t('common.reload')}
              </button>
            </div>

            {ticketsLoading && tickets.length === 0 ? (
              <LoadingSkeleton variant="list" count={3} label={t('help.tickets.loading')} />
            ) : ticketsError && tickets.length === 0 ? (
              <ErrorState
                error={ticketsError}
                contextLabel={t('help.tickets.contextLabel')}
                onRetry={() => void loadMyTickets()}
              />
            ) : tickets.length === 0 ? (
              <EmptyState
                compact
                icon={Ticket}
                title={t('help.tickets.emptyTitle')}
                description={t('help.tickets.emptyDescription')}
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
                  {tickets.map((ticket) => {
                    const active = selectedRef === ticket.ref;
                    return (
                      <button
                        key={ticket.id}
                        type="button"
                        onClick={() => void loadTicketDetail(ticket.ref)}
                        className={`w-full p-3.5 text-left transition-colors space-y-1 ${
                          active
                            ? 'bg-[var(--brand-tint-soft)]'
                            : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[var(--brand-text)]">
                            {ticket.ref}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              ticket.pipelineStatus === 'selesai'
                                ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                : 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]'
                            }`}
                          >
                            {PIPELINE_LABEL_MAP[ticket.pipelineStatus]}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                          {ticket.subject || t('help.tickets.untitled')}
                        </p>
                        <p className="text-[11px] text-[var(--text-ink-3)] font-mono">
                          {t('help.tickets.updated')}{' '}
                          {new Date(ticket.updatedAt).toLocaleString(getIntlTag(locale), {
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
                      {t('help.tickets.selectHint')}
                    </p>
                  ) : detailLoading && !selectedTicket ? (
                    <LoadingSkeleton variant="list" count={2} label={t('help.tickets.loadingThread')} />
                  ) : selectedTicket ? (
                    <>
                      <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] font-bold text-[var(--brand-text)]">
                            {selectedTicket.ref}
                          </p>
                          <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                            {selectedTicket.subject || t('help.tickets.untitled')}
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
                                {msg.sender === 'support' ? t('help.tickets.supportSender', { name: msg.senderName }) : msg.senderName}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--text-ink-3)]">
                                {new Date(msg.createdAt).toLocaleString(getIntlTag(locale), {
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
                          {t('help.tickets.closed')}
                        </p>
                      ) : (
                        <form onSubmit={handleReplyTicket} className="space-y-2">
                          <textarea
                            rows={2}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder={t('help.tickets.replyPlaceholder')}
                            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                          />
                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={replyBusy || !replyText.trim()}
                              className="btn-brand inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" aria-hidden="true" />
                              {replyBusy ? t('common.sending') : t('help.tickets.reply')}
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
  const { t, locale } = useI18n();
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
      pushToast(err instanceof Error ? err.message : t('audit.loadFailed'), 'error');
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

  const auditCharts = useMemo(() => {
    const catCounts = new Map<string, number>();
    const dayCounts = new Map<string, { label: string; count: number; sortKey: number }>();
    const catColors: Record<string, string> = {
      auth: 'var(--semantic-info)',
      roster: 'var(--semantic-success)',
      grades: 'var(--brand-action)',
      ai: 'var(--semantic-accent)',
      support: 'var(--semantic-warning)',
      live_class: 'var(--semantic-info)',
      admin: 'var(--brand-600)',
      impersonation: 'var(--semantic-danger)',
    };
    for (const log of logs) {
      catCounts.set(log.category, (catCounts.get(log.category) ?? 0) + 1);
      const ts = Date.parse(log.timestamp);
      if (Number.isFinite(ts)) {
        const d = new Date(ts);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const label = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const sortKey = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const existing = dayCounts.get(key) ?? { label, count: 0, sortKey };
        existing.count += 1;
        dayCounts.set(key, existing);
      }
    }
    const categoryBars = Array.from(catCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat, count]) => ({
        id: cat,
        label: cat,
        value: count,
        color: catColors[cat] ?? 'var(--brand-action)',
        monoLabel: true,
      }));
    const timelineBuckets: TimelineBucket[] = Array.from(dayCounts.entries())
      .sort((a, b) => a[1].sortKey - b[1].sortKey)
      .slice(-14)
      .map(([id, item]) => ({ id, label: item.label, value: item.count }));
    return { categoryBars, timelineBuckets };
  }, [logs]);

  const handleExport = () => {
    downloadTextFile('larasv2_audit_logs.json', JSON.stringify(visibleLogs, null, 2), 'application/json');
    pushToast(t('audit.exported'), 'success');
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('audit.eyebrow')}
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1 flex items-center gap-2">
            <Shield className="w-6 h-6 text-[var(--brand-text)]" />
            {t('audit.title')}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FilterButton
            size="sm"
            label={t('files.filter.button')}
            headerTitle={t('audit.filterAria')}
            ariaLabel={t('audit.filterAria')}
            activeCount={catFilter !== 'all' ? 1 : 0}
            resetLabel={t('files.filter.reset')}
            onReset={() => setCatFilter('all')}
            panelClassName="w-[250px] p-3.5"
          >
            {({ close }) => (
              <FilterSection label={t('audit.filterAria')}>
                <FilterOptionList
                  layout="list"
                  value={catFilter}
                  onChange={(val) => {
                    setCatFilter(val);
                    close();
                  }}
                  options={[
                    { value: 'all', label: t('audit.category.all') },
                    { value: 'auth', label: t('audit.category.auth') },
                    { value: 'roster', label: t('audit.category.roster') },
                    { value: 'grades', label: t('audit.category.grades') },
                    { value: 'ai', label: t('audit.category.ai') },
                    { value: 'support', label: t('audit.category.support') },
                    { value: 'live_class', label: t('audit.category.liveClass') },
                    { value: 'admin', label: t('audit.category.admin') },
                    { value: 'impersonation', label: t('audit.category.impersonation') },
                  ]}
                />
              </FilterSection>
            )}
          </FilterButton>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('common.reload')}
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="btn-brand inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" />
            {t('audit.exportJson')}
          </button>
        </div>
      </header>

      {logs.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 bento-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                <span>{t('audit.title')}</span>
              </h2>
              <span className="font-mono text-[11px] font-semibold text-[var(--text-ink-2)] tabular-nums">
                {logs.length}
              </span>
            </div>
            <AdminTimelineChart
              buckets={auditCharts.timelineBuckets}
              color="var(--brand-action)"
              height={128}
              ariaLabel={t('audit.title')}
              emptyLabel={t('audit.emptyTitle')}
            />
          </section>

          <section className="lg:col-span-5 bento-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)] flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                <span>{t('audit.col.category')}</span>
              </h2>
              {catFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setCatFilter('all')}
                  className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                >
                  {t('files.filter.reset')}
                </button>
              )}
            </div>
            <AdminHorizontalBarChart
              maxItems={5}
              activeId={catFilter === 'all' ? null : catFilter}
              onSelect={(cat) => setCatFilter(catFilter === cat ? 'all' : cat)}
              items={auditCharts.categoryBars}
              emptyLabel={t('audit.emptyTitle')}
            />
          </section>
        </div>
      )}

      <div className="bento-card overflow-hidden">
        {loading ? (
          <div className="p-4">
            <LoadingSkeleton variant="table" count={6} label={t('audit.loading')} />
          </div>
        ) : loadError && logs.length === 0 ? (
          <div className="p-4">
            <ErrorState
              error={loadError}
              contextLabel={t('audit.contextLabel')}
              onRetry={() => void loadLogs()}
            />
          </div>
        ) : visibleLogs.length === 0 ? (
          <div className="p-4">
            <EmptyState
              compact
              icon={Shield}
              title={t('audit.emptyTitle')}
              description={t('audit.emptyDescription')}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[720px]">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">{t('audit.col.time')}</th>
                  <th className="py-3 px-4 font-medium">{t('audit.col.category')}</th>
                  <th className="py-3 px-4 font-medium">{t('audit.col.actor')}</th>
                  <th className="py-3 px-4 font-medium">{t('audit.col.actionTarget')}</th>
                  <th className="py-3 px-4 font-medium">{t('audit.col.details')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {visibleLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--bg-surface-2)]/70">
                    <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-ink-3)] whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString(getIntlTag(locale), {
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
                          {t('audit.actedBy')} {log.actedByAdminName}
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
