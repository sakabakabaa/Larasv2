import React from 'react';
import { ArrowLeft, Cookie, Database, Lock, ShieldCheck } from 'lucide-react';
import { useI18n } from '../i18n';
import { LarasLogo } from './LarasLogo';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeToggle } from './ThemeToggle';

export type LegalNoticeKind = 'privacy' | 'cookies';

export const LEGAL_NAV_EVENT = 'laras:legal-nav';

export function getLegalNoticeFromPath(pathname: string): LegalNoticeKind | null {
  const clean = pathname.replace(/\/+$/, '').toLowerCase();
  if (clean === '/privacy' || clean === '/privasi') return 'privacy';
  if (clean === '/cookies' || clean === '/cookie') return 'cookies';
  return null;
}

let addressBeforeNotice: string | null = null;

/** Where closing the notice should lead: the page it was opened from, or home for a direct visit. */
export function takeAddressBeforeNotice(): string {
  const address = addressBeforeNotice ?? '/';
  addressBeforeNotice = null;
  return address;
}

export function openLegalNotice(kind: LegalNoticeKind): void {
  if (typeof window === 'undefined') return;
  const target = kind === 'privacy' ? '/privacy' : '/cookies';
  if (window.location.pathname !== target) {
    if (!getLegalNoticeFromPath(window.location.pathname)) {
      const { pathname, search, hash } = window.location;
      addressBeforeNotice = `${pathname}${search}${hash}`;
    }
    window.history.pushState(window.history.state, '', target);
  }
  window.dispatchEvent(new CustomEvent(LEGAL_NAV_EVENT, { detail: { kind } }));
}

interface LegalNoticePageProps {
  kind: LegalNoticeKind;
  onSwitch: (kind: LegalNoticeKind) => void;
  onClose: () => void;
}

const STORAGE_INVENTORY = [
  {
    name: 'larasv2_session',
    type: 'Cookie (HttpOnly, Secure, SameSite=Lax)',
    durationId: 'Hingga 1 tahun (diperpanjang otomatis saat aktif; dihapus saat keluar)',
    durationEn: 'Up to 1 year (sliding renewal while active; cleared on sign-out)',
    purposeId: 'Menjaga sesi login, autentikasi WebSocket obrolan, dan perlindungan CSRF.',
    purposeEn: 'Maintains your authenticated session, WebSocket chat auth, and CSRF protection.',
    categoryId: 'Sangat Diperlukan',
    categoryEn: 'Strictly Necessary',
  },
  {
    name: 'laras_theme',
    type: 'localStorage',
    durationId: 'Persisten di peramban Anda',
    durationEn: 'Persistent in your browser',
    purposeId: 'Menyimpan preferensi tema terang/gelap sebelum halaman dirender.',
    purposeEn: 'Remembers your light or dark theme before first paint.',
    categoryId: 'Fungsional',
    categoryEn: 'Functional',
  },
  {
    name: 'laras_motion_pref',
    type: 'localStorage',
    durationId: 'Persisten di peramban Anda',
    durationEn: 'Persistent in your browser',
    purposeId: 'Menyimpan preferensi pengurangan animasi (aksesibilitas).',
    purposeEn: 'Remembers your reduced-motion accessibility preference.',
    categoryId: 'Fungsional',
    categoryEn: 'Functional',
  },
  {
    name: 'larasv2_locale',
    type: 'localStorage',
    durationId: 'Persisten di peramban Anda',
    durationEn: 'Persistent in your browser',
    purposeId: 'Menyimpan pilihan bahasa antarmuka (Indonesia/Inggris) lintas tab.',
    purposeEn: 'Stores your interface language choice (Indonesian/English) across tabs.',
    categoryId: 'Fungsional',
    categoryEn: 'Functional',
  },
  {
    name: 'laras:notif:*:v1:<user id>',
    type: 'localStorage',
    durationId: 'Persisten di peramban Anda',
    durationEn: 'Persistent in your browser',
    purposeId: 'Menyimpan salinan daftar pemberitahuan, penanda yang sudah dilihat, penanda animasi perayaan, dan pengaturan pemberitahuan Anda.',
    purposeEn: 'Keeps a copy of your notification list, which notifications you have seen, whether the celebration animation was shown, and your notification settings.',
    categoryId: 'Fungsional',
    categoryEn: 'Functional',
  },
  {
    name: 'laras-sidebar-collapsed-groups, larasv2:nav-scroll-positions, larasv2:ws:*:left, larasv2:ws:*:right',
    type: 'localStorage',
    durationId: 'Persisten di peramban Anda',
    durationEn: 'Persistent in your browser',
    purposeId: 'Mengingat grup menu yang diciutkan, posisi gulir halaman, dan lebar panel kiri/kanan.',
    purposeEn: 'Remembers which menu groups are collapsed, page scroll positions, and the width of the left and right panels.',
    categoryId: 'Fungsional',
    categoryEn: 'Functional',
  },
  {
    name: 'laras:penilaian:* (dosen)',
    type: 'localStorage',
    durationId: 'Persisten di peramban dosen',
    durationEn: 'Persistent in the lecturer’s browser',
    purposeId: 'Khusus dosen: mata kuliah terakhir yang dibuka di Penilaian, tata letak tabel (lebar dan urutan kolom, kepadatan, mode layar penuh), dan catatan penyesuaian nilai akhir per mata kuliah.',
    purposeEn: 'Lecturers only: the last course opened in Grades, the table layout (column widths and order, density, full-screen mode), and final-grade adjustment notes per course.',
    categoryId: 'Fungsional',
    categoryEn: 'Functional',
  },
  {
    name: 'laras:aiGradingImported:v1:*',
    type: 'localStorage',
    durationId: 'Persisten di peramban dosen',
    durationEn: 'Persistent in the lecturer’s browser',
    purposeId: 'Khusus dosen: penanda tugas yang nilainya diimpor dari hasil penilaian AI agar tetap terlihat di antrean penilaian.',
    purposeEn: 'Lecturers only: marks submissions whose grades were imported from AI grading so they stay visible in the grading queue.',
    categoryId: 'Fungsional',
    categoryEn: 'Functional',
  },
  {
    name: 'larasv2:auth-sync-event, larasv2:impersonation-sync-event',
    type: 'localStorage',
    durationId: 'Sementara (sinyal lintas tab)',
    durationEn: 'Transient (cross-tab sync signal)',
    purposeId: 'Menyelaraskan status masuk/keluar antar tab peramban.',
    purposeEn: 'Synchronizes sign-in and sign-out state across browser tabs.',
    categoryId: 'Sangat Diperlukan',
    categoryEn: 'Strictly Necessary',
  },
  {
    name: 'laras-guest-support*, laras-login-help-prompt-dismissed',
    type: 'sessionStorage / localStorage',
    durationId: 'Selama sesi tab (dihapus otomatis saat login)',
    durationEn: 'Tab session only (automatically cleared on sign-in)',
    purposeId: 'Menjaga percakapan bantuan login tamu sebelum autentikasi.',
    purposeEn: 'Preserves your unauthenticated login-help support chat before sign-in.',
    categoryId: 'Sangat Diperlukan (Saat Digunakan)',
    categoryEn: 'Strictly Necessary (On Demand)',
  },
];

export const LegalNoticePage: React.FC<LegalNoticePageProps> = ({
  kind,
  onSwitch,
  onClose,
}) => {
  const { locale } = useI18n();
  const isId = locale === 'id';

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] flex flex-col">
      <header className="sticky top-0 z-20 bg-[var(--bg-canvas)]/90 backdrop-blur-md border-b border-[var(--border-subtle)]">
        <div className="max-w-4xl mx-auto px-5 sm:px-8 h-[var(--app-header-h)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isId ? 'Kembali' : 'Back'}</span>
            </button>
            <div className="h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
            <LarasLogo size="sm" />
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-ink-3)] uppercase tracking-wider">
              {isId ? 'Kepatuhan & Transparansi Data' : 'Compliance & Data Transparency'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-ink)] mt-1">
              {kind === 'privacy'
                ? isId
                  ? 'Pemberitahuan Privasi'
                  : 'Privacy Notice'
                : isId
                ? 'Kebijakan Cookie & Penyimpanan Peramban'
                : 'Cookie & Browser Storage Policy'}
            </h1>
            <p className="text-xs text-[var(--text-ink-3)] mt-1.5">
              {isId ? 'Terakhir diperbarui: 1 Desember 2026' : 'Last updated: December 1, 2026'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label={isId ? 'Pilih dokumen legal' : 'Select legal document'}
            className="inline-flex p-1 rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={kind === 'privacy'}
              onClick={() => onSwitch('privacy')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                kind === 'privacy'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-sm'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isId ? 'Privasi' : 'Privacy'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === 'cookies'}
              onClick={() => onSwitch('cookies')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                kind === 'cookies'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-sm'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Cookie className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isId ? 'Cookie & Penyimpanan' : 'Cookies & Storage'}</span>
            </button>
          </div>
        </div>

        {kind === 'cookies' ? (
          <div className="space-y-5">
            <section className="bento-card p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
                <Lock className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                <h2>
                  {isId
                    ? 'Hanya Cookie & Penyimpanan Esensial (Tanpa Pelacak Pihak Ketiga)'
                    : 'Essential Cookies & Storage Only (No Third-Party Trackers)'}
                </h2>
              </div>
              <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">
                {isId
                  ? 'LARAS (laraslernen.com) tidak menggunakan cookie iklan, piksel pemasaran, maupun analitik pihak ketiga. Kami hanya menggunakan satu cookie sesi pihak pertama yang diamankan (HttpOnly, Secure, SameSite=Lax) serta penyimpanan peramban lokal untuk preferensi tampilan dan bantuan login. Font antarmuka disajikan langsung dari server kami sendiri tanpa memuat skrip pelacak eksternal.'
                  : 'LARAS (laraslernen.com) does not use advertising cookies, marketing pixels, or third-party behavioral analytics. We only use a single hardened first-party session cookie (HttpOnly, Secure, SameSite=Lax) and local browser storage for user-requested interface preferences and login support. Interface fonts are self-hosted directly from our own server with no third-party tracking requests.'}
              </p>
            </section>

            <section className="bento-card p-6 space-y-4">
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                {isId ? 'Daftar Cookie & Penyimpanan Peramban' : 'Cookie & Browser Storage Inventory'}
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[var(--text-ink-3)]">
                      <th className="py-2.5 pr-4 font-semibold">{isId ? 'Nama / Kunci' : 'Name / Key'}</th>
                      <th className="py-2.5 pr-4 font-semibold">{isId ? 'Mekanisme' : 'Mechanism'}</th>
                      <th className="py-2.5 pr-4 font-semibold">{isId ? 'Kategori' : 'Category'}</th>
                      <th className="py-2.5 pr-4 font-semibold">{isId ? 'Durasi' : 'Retention'}</th>
                      <th className="py-2.5 font-semibold">{isId ? 'Tujuan' : 'Purpose'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-ink-2)]">
                    {STORAGE_INVENTORY.map((item) => (
                      <tr key={item.name} className="align-top">
                        <td className="py-3 pr-4 font-mono-tabular text-[var(--text-ink)] font-medium">
                          {item.name}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">{item.type}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <span className="inline-flex px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink)] font-medium">
                            {isId ? item.categoryId : item.categoryEn}
                          </span>
                        </td>
                        <td className="py-3 pr-4">{isId ? item.durationId : item.durationEn}</td>
                        <td className="py-3">{isId ? item.purposeId : item.purposeEn}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-[var(--text-ink-3)] leading-relaxed">
                {isId
                  ? 'Karena seluruh penyimpanan di atas bersifat sangat diperlukan atau fungsional atas permintaan pengguna, spanduk persetujuan cookie non-esensial tidak diperlukan. Jika di masa mendatang kami menambahkan analitik atau integrasi pihak ketiga non-esensial, kami akan meminta persetujuan eksplisit terlebih dahulu.'
                  : 'Because all items above are strictly necessary or user-requested functional preferences, a non-essential cookie consent banner is not required. If we introduce non-essential analytics or third-party embeds in the future, we will request explicit opt-in consent before loading them.'}
              </p>
            </section>
          </div>
        ) : (
          <div className="space-y-5 text-sm text-[var(--text-ink-2)] leading-relaxed">
            <section className="bento-card p-6 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
                <ShieldCheck className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                <h2>{isId ? '1. Ruang Lingkup & Dasar Hukum' : '1. Scope & Legal Basis'}</h2>
              </div>
              <p>
                {isId
                  ? 'Pemberitahuan ini menjelaskan bagaimana LARAS (laraslernen.com) mengumpulkan, menggunakan, menyimpan, dan melindungi data pribadi mahasiswa, dosen, dan administrator sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP) serta prinsip perlindungan data internasional (termasuk GDPR bagi pengguna yang mengakses dari wilayah UE).'
                  : 'This notice explains how LARAS (laraslernen.com) collects, uses, stores, and protects personal data of students, lecturers, and administrators in line with Indonesia’s Personal Data Protection Law (Law No. 27 of 2022 / UU PDP) and international data protection principles (including GDPR for visitors accessing from the EU).'}
              </p>
            </section>

            <section className="bento-card p-6 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
                <Database className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                <h2>{isId ? '2. Data yang Kami Proses' : '2. Personal Data We Process'}</h2>
              </div>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong className="text-[var(--text-ink)]">
                    {isId ? 'Identitas & Akun:' : 'Account & Identity:'}
                  </strong>{' '}
                  {isId
                    ? 'Nama lengkap, NIM/NIP, alamat email utama dan email pemulihan, peran (mahasiswa/dosen/admin), serta kata sandi terenkripsi (bcrypt).'
                    : 'Full name, student/staff ID (NIM), primary and recovery email addresses, role (student/lecturer/admin), and hashed passwords (bcrypt).'}
                </li>
                <li>
                  <strong className="text-[var(--text-ink)]">
                    {isId ? 'Aktivitas Akademik:' : 'Academic Activity:'}
                  </strong>{' '}
                  {isId
                    ? 'Kehadiran kelas, teks latihan/tugas bahasa Jerman, nilai, umpan balik dosen, serta berkas yang diunggah ke penyimpanan privat kelas.'
                    : 'Class attendance, German writing submissions, grades, lecturer feedback, and files uploaded to private course storage.'}
                </li>
                <li>
                  <strong className="text-[var(--text-ink)]">
                    {isId ? 'Dukungan & Keamanan:' : 'Support & Security:'}
                  </strong>{' '}
                  {isId
                    ? 'Tiket bantuan login (termasuk obrolan bantuan tamu), log audit tindakan administratif, serta log galat teknis yang telah dibersihkan dari kredensial dan disimpan selama 30 hari.'
                    : 'Login support tickets (including guest help chats), administrative audit logs, and credential-scrubbed technical error logs retained for 30 days.'}
                </li>
              </ul>
            </section>

            <section className="bento-card p-6 space-y-2.5">
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                {isId ? '3. Pemroses Pihak Ketiga & Ekspor Riset' : '3. Third-Party Processors & Research Exports'}
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong className="text-[var(--text-ink)]">
                    {isId ? 'Basis Data & Penyimpanan Berkas:' : 'Database & File Storage:'}
                  </strong>{' '}
                  {isId
                    ? 'PostgreSQL dan bucket privat Supabase Storage (diakses hanya melalui tautan bertanda tangan dari server).'
                    : 'PostgreSQL and a private Supabase Storage bucket (accessed only through server-signed links).'}
                </li>
                <li>
                  <strong className="text-[var(--text-ink)]">
                    {isId ? 'Evaluasi & Asisten AI:' : 'AI Grading & Assistant:'}
                  </strong>{' '}
                  {isId
                    ? 'Jika diaktifkan oleh dosen/admin, teks tugas dapat dikirim ke penyedia model AI terkonfigurasi (misalnya Google Gemini) semata-mata untuk membantu umpan balik pembelajaran.'
                    : 'When enabled by lecturers/admins, assignment text may be sent to configured AI providers (such as Google Gemini) solely to assist with learning feedback.'}
                </li>
                <li>
                  <strong className="text-[var(--text-ink)]">
                    {isId ? 'Pseudonimisasi Riset:' : 'Research Pseudonymization:'}
                  </strong>{' '}
                  {isId
                    ? 'Ekspor CSV riset mengganti ID mahasiswa dengan hash HMAC-SHA256 searah dan mencatat setiap aktivitas ekspor di log audit.'
                    : 'Research CSV exports replace student IDs with a one-way HMAC-SHA256 pseudonym and record every export in the audit log.'}
                </li>
              </ul>
            </section>

            <section className="bento-card p-6 space-y-2.5">
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                {isId ? '4. Retensi, Hak Subjek Data & Kontak' : '4. Retention, Your Rights & Contact'}
              </h2>
              <p>
                {isId
                  ? 'Data akademik disimpan selama masa studi dan kebutuhan arsip institusi; log galat teknis dihapus otomatis setelah 30 hari; cookie sesi berlaku maksimal 1 tahun (dapat dicabut kapan saja dengan keluar dari akun).'
                  : 'Academic records are retained for the duration of study and institutional archiving requirements; technical error logs expire after 30 days; session cookies last up to 1 year and can be revoked anytime by signing out.'}
              </p>
              <p>
                {isId
                  ? 'Sesuai UU PDP, Anda berhak meminta akses, perbaikan, pembaruan, penghentian pemrosesan, atau penghapusan data pribadi Anda. Hubungi administrator mata kuliah atau kirim permintaan melalui menu Bantuan & Pengaturan di LARAS (atau hubungi pengelola domain laraslernen.com).'
                  : 'Under UU PDP and applicable data protection laws, you have the right to request access, correction, update, restriction, or deletion of your personal data. Contact your course administrator or submit a request via the Help & Settings menu in LARAS (or reach the laraslernen.com domain administrator).'}
              </p>
            </section>
          </div>
        )}
      </main>

      <footer className="py-5 px-5 text-center text-xs text-[var(--text-ink-3)] border-t border-[var(--border-subtle)]">
        <span>LARAS</span>
        <span className="mx-1.5" aria-hidden="true">·</span>
        <span>laraslernen.com</span>
      </footer>
    </div>
  );
};
