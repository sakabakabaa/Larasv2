import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  Inbox,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import {
  AuditEntry,
  RedactedAiStatus,
  SupportConversation,
  api,
  unwrapResult,
} from '../../data/api';
import { ForbiddenState, LoadingSkeleton } from '../states';

export const AdminOverviewView: React.FC = () => {
  const { authUser, role, navigate, supportUnreadCount } = useLMS();
  const [loading, setLoading] = useState(true);
  const [openTickets, setOpenTickets] = useState<SupportConversation[]>([]);
  const [studentCount, setStudentCount] = useState(0);
  const [lecturerCount, setLecturerCount] = useState(0);
  const [aiStatus, setAiStatus] = useState<RedactedAiStatus | null>(null);
  const [recentLogs, setRecentLogs] = useState<AuditEntry[]>([]);

  const loadSummary = useCallback(async () => {
    if (role !== 'admin') return;
    setLoading(true);
    try {
      const [inboxRes, usersRes, aiRes, auditRes] = await Promise.allSettled([
        api.support.listInbox(),
        api.roster.listUsers(),
        api.ai.status(),
        api.audit.list(),
      ]);

      if (inboxRes.status === 'fulfilled') {
        const data = unwrapResult(inboxRes.value);
        setOpenTickets(data.conversations.filter((c) => c.status !== 'resolved'));
      }
      if (usersRes.status === 'fulfilled') {
        const data = unwrapResult(usersRes.value);
        setStudentCount(data.students.length);
        setLecturerCount(data.lecturers.length);
      }
      if (aiRes.status === 'fulfilled') {
        setAiStatus(unwrapResult(aiRes.value));
      }
      if (auditRes.status === 'fulfilled') {
        const data = unwrapResult(auditRes.value);
        setRecentLogs(data.logs.slice(0, 5));
      }
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  if (role !== 'admin') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            Konsol Administrator
          </p>
          <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-ink)] tracking-tight mt-1">
            Selamat datang, {authUser?.name ?? 'Administrator'}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-ink-2)] mt-1">
            Ringkasan operasional platform: antrean dukungan, aktivasi pengguna, konfigurasi AI global, dan audit.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSummary()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Muat Ulang Ringkasan
        </button>
      </header>

      {loading && recentLogs.length === 0 && studentCount === 0 ? (
        <LoadingSkeleton variant="dashboard" label="Memuat ringkasan admin..." />
      ) : (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => navigate({ view: 'dukungan' })}
              className="bento-card p-5 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">Dukungan Aktif</span>
                <Inbox className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
                {openTickets.length}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)]">
                {supportUnreadCount} pesan belum dibaca
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: 'pengguna' })}
              className="bento-card p-5 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">Pengguna Terdaftar</span>
                <Users className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
                {studentCount + lecturerCount}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)]">
                {studentCount} mahasiswa · {lecturerCount} dosen
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: 'ai_providers' })}
              className="bento-card p-5 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">Status AI Global</span>
                <Cpu className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-sm font-semibold text-[var(--text-ink)] truncate">
                {aiStatus?.configured
                  ? `${aiStatus.defaultProviderName} (${aiStatus.defaultModel})`
                  : 'Belum dikonfigurasi'}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)]">
                {aiStatus?.configured ? 'Aktif untuk seluruh kelas' : 'Perlu pengaturan penyedia'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: 'audit' })}
              className="bento-card p-5 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">Audit & Galat</span>
                <Shield className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
                {recentLogs.length > 0 ? `${recentLogs.length}+` : '0'}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)]">
                Catatan audit global terbaru
              </p>
            </button>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bento-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  Tiket Dukungan Terbuka
                </h2>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'dukungan' })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
                >
                  Buka Dukungan
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              {openTickets.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)] py-4">
                  Tidak ada percakapan dukungan tamu yang menunggu balasan.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {openTickets.slice(0, 4).map((t) => (
                    <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                          {t.studentName} <span className="font-mono text-[var(--text-ink-3)]">({t.nim})</span>
                        </p>
                        <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                          {t.messages[t.messages.length - 1]?.body ?? 'Belum ada pesan'}
                        </p>
                      </div>
                      {t.unreadByLecturer > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                          {t.unreadByLecturer} baru
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bento-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  Aktivitas Audit Terbaru
                </h2>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'audit' })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
                >
                  Lihat Semua
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              {recentLogs.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)] py-4">
                  Belum ada catatan audit terbaru.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {recentLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                          {log.action} · {log.target}
                        </p>
                        <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                          {log.actorName} — {log.details}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] font-mono text-[10px] uppercase text-[var(--text-ink-2)] shrink-0">
                        {log.category}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="bento-card p-4 flex flex-wrap items-center justify-between gap-3 border border-[var(--border-subtle)]">
            <div className="flex items-center gap-2.5 text-xs text-[var(--text-ink-2)]">
              <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" aria-hidden="true" />
              <span>
                Modul lanjutan (CRM User 360, Papan Tiket Kanban, Impersonasi Baca-Saja, dan Telemetri Galat) dijadwalkan pada Fase P2–P4.
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate({ view: 'galat' })}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              Lihat Status Galat
            </button>
          </section>
        </>
      )}
    </div>
  );
};
