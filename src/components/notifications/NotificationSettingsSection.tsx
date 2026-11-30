import React, { useMemo, useState } from 'react';
import { Bell, ChevronDown, Code2, Eye, Mail } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n, useT } from '../../i18n';
import {
  renderGradeReleasedBatchEmail,
  renderGradeReleasedEmail,
  type GradeReleasedEmailItem,
} from '../../emails/gradeReleasedEmail';
import { getFirstName } from '../../shared/notifications';

const SAMPLE_BATCH_ITEMS: GradeReleasedEmailItem[] = [
  {
    kind: 'grade_released',
    title: 'Analisis Studi Kasus Regresi Linear',
    courseCode: 'IF-301',
    url: '/assignment/crs-data/asg-1',
    releasedAt: '2026-04-12T08:01:00.000Z',
  },
  {
    kind: 'live_results_released',
    title: 'Kuis Langsung Sesi 6: Arsitektur Informasi',
    courseCode: 'IF-304',
    url: '/live-class/crs-ux/live-1',
    releasedAt: '2026-04-12T08:03:00.000Z',
  },
  {
    kind: 'grade_released',
    title: 'Wireframe Interaktif Alur Pendaftaran',
    courseCode: 'IF-304',
    url: '/assignment/crs-ux/asg-2',
    releasedAt: '2026-04-12T08:04:00.000Z',
    isUpdated: true,
  },
  {
    kind: 'grade_released',
    title: 'Laporan Praktikum Visualisasi Distribusi',
    courseCode: 'IF-301',
    url: '/assignment/crs-data/asg-3',
    releasedAt: '2026-04-12T08:05:00.000Z',
  },
  {
    kind: 'gradebook_published',
    title: 'Analisis Data Terapan',
    courseCode: 'IF-301',
    url: '/kelas/crs-data/nilai',
    releasedAt: '2026-04-12T08:06:00.000Z',
  },
  {
    kind: 'grade_released',
    title: 'Esai Refleksi Etika Pengumpulan Data',
    courseCode: 'IF-301',
    url: '/assignment/crs-data/asg-4',
    releasedAt: '2026-04-12T08:07:00.000Z',
  },
  {
    kind: 'grade_released',
    title: 'Audit Aksesibilitas Kontras Warna',
    courseCode: 'IF-304',
    url: '/assignment/crs-ux/asg-5',
    releasedAt: '2026-04-12T08:08:00.000Z',
  },
];

export const NotificationSettingsSection: React.FC = () => {
  const { authUser, notificationPrefs } = useLMS();
  const t = useT();
  const { locale: rawLocale } = useI18n();
  const locale: 'id' | 'en' = rawLocale === 'en' ? 'en' : 'id';

  const [previewOpen, setPreviewOpen] = useState(false);
  const [templateKind, setTemplateKind] = useState<'single' | 'batch'>('single');
  const [formatView, setFormatView] = useState<'html' | 'text'>('html');

  const studentFirstName = getFirstName(
    authUser?.name,
    locale === 'id' ? 'Nadia' : 'Nadia'
  );

  const renderedEmail = useMemo(() => {
    if (templateKind === 'single') {
      return renderGradeReleasedEmail({
        locale,
        studentFirstName,
        item: SAMPLE_BATCH_ITEMS[0],
        settingsUrl: '/settings/notifications',
      });
    }
    return renderGradeReleasedBatchEmail({
      locale,
      studentFirstName,
      items: SAMPLE_BATCH_ITEMS,
      notificationsUrl: '/pemberitahuan',
      settingsUrl: '/settings/notifications',
    });
  }, [templateKind, locale, studentFirstName]);

  return (
    <div className="space-y-4">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-base font-bold text-[var(--text-ink)]">
            {t('settings.notifications.title')}
          </h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-1">
            {t('settings.notifications.subtitle')}
          </p>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {/* Channel 1: In-app (always on) */}
          <div className="py-4 first:pt-0 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[var(--text-ink)]">
                    {t('settings.notifications.inAppTitle')}
                  </p>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                    {t('settings.notifications.alwaysOn')}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-ink-3)] mt-1 leading-relaxed">
                  {t('settings.notifications.inAppDesc')}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={true}
              disabled
              aria-label={t('settings.notifications.inAppTitle')}
              className="relative inline-flex h-6 w-11 shrink-0 rounded-full bg-[var(--brand-action)] opacity-60 cursor-not-allowed items-center px-0.5"
            >
              <span className="inline-block h-5 w-5 translate-x-5 rounded-full bg-white shadow-xs" />
            </button>
          </div>

          {/* Channel 2: Email (future channel, off by default, disabled with Coming soon note) */}
          <div className="py-4 last:pb-0 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[var(--text-ink)]">
                    {t('settings.notifications.emailTitle')}
                  </p>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)]">
                    {t('settings.notifications.comingSoon')}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-ink-3)] mt-1 leading-relaxed">
                  {t('settings.notifications.emailDesc')}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={notificationPrefs.emailOnRelease}
              disabled
              aria-label={t('settings.notifications.emailTitle')}
              className="relative inline-flex h-6 w-11 shrink-0 rounded-full bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] opacity-60 cursor-not-allowed items-center px-0.5"
            >
              <span className="inline-block h-5 w-5 translate-x-0 rounded-full bg-[var(--bg-surface)] shadow-xs" />
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Email Template Preview (pure templates from src/emails/gradeReleasedEmail.ts) */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setPreviewOpen((v) => !v)}
          aria-expanded={previewOpen}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)]/60 transition-colors"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--text-ink)]">
              {t('settings.notifications.previewTitle')}
            </p>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {t('settings.notifications.previewSubtitle')}
            </p>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-ink-3)] shrink-0 transition-transform ${
              previewOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {previewOpen && (
          <div className="px-5 pb-5 pt-2 border-t border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5">
                <button
                  type="button"
                  onClick={() => setTemplateKind('single')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    templateKind === 'single'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-2xs'
                      : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {t('settings.notifications.previewSingle')}
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateKind('batch')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    templateKind === 'batch'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-2xs'
                      : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {t('settings.notifications.previewBatch')}
                </button>
              </div>

              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5">
                <button
                  type="button"
                  onClick={() => setFormatView('html')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    formatView === 'html'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-2xs'
                      : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  HTML
                </button>
                <button
                  type="button"
                  onClick={() => setFormatView('text')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    formatView === 'text'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-2xs'
                      : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('settings.notifications.previewPlainText')}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-[var(--text-ink-3)]">
                {t('settings.notifications.previewSubject')}:{' '}
              </span>
              <span className="font-semibold text-[var(--text-ink)]">
                {renderedEmail.subject}
              </span>
            </div>

            {formatView === 'html' ? (
              <iframe
                title={t('settings.notifications.previewTitle')}
                sandbox=""
                srcDoc={renderedEmail.html}
                className="w-full h-[380px] rounded-xl border border-[var(--border-subtle)] bg-white"
              />
            ) : (
              <pre className="w-full max-h-[380px] overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs font-mono text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                {renderedEmail.text}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
