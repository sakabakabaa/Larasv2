import React, { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Shield } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course } from '../types/lms';
import { ApiError, AuditEntry, api, toApiError, unwrapResult } from '../data/api';
import { downloadTextFile } from '../utils/formatters';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from './states';

export const CourseAuditTab: React.FC<{ course: Course }> = ({ course }) => {
  const { role, navigate, pushToast } = useLMS();
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [catFilter, setCatFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const loadLogs = useCallback(async () => {
    if (role !== 'dosen') return;
    setLoading(true);
    setError(null);
    try {
      const data = unwrapResult(await api.audit.listForCourse(course.id));
      setLogs(data.logs);
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      pushToast(apiErr.message || 'Gagal memuat log aktivitas kelas.', 'error');
    } finally {
      setLoading(false);
    }
  }, [course.id, pushToast, role]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  if (role !== 'dosen') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

  const visibleLogs = logs.filter((l) => catFilter === 'all' || l.category === catFilter);

  const handleExport = () => {
    const safeCode = course.code.toLowerCase().replace(/\s+/g, '_');
    downloadTextFile(
      `larasv2_${safeCode}_activity_logs.json`,
      JSON.stringify(visibleLogs, null, 2),
      'application/json'
    );
    pushToast('Log aktivitas kelas diekspor (JSON)', 'success');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-ink)] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
            Log Aktivitas Kelas
          </h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
            Riwayat aktivitas baca-saja untuk {course.code} — {course.title}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter kategori log aktivitas"
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
          >
            <option value="all">Semua kategori</option>
            <option value="grades">Nilai & Revisi</option>
            <option value="live_class">Kelas Terjadwal</option>
            <option value="ai">Alat AI Kelas</option>
            <option value="roster">Mahasiswa & Kehadiran</option>
            <option value="support">Laporan & Dukungan</option>
            <option value="auth">Akses</option>
          </select>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Muat Ulang
          </button>
          <button
            type="button"
            disabled={visibleLogs.length === 0}
            onClick={handleExport}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Ekspor JSON
          </button>
        </div>
      </div>

      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="p-4">
            <LoadingSkeleton variant="list" count={4} label="Memuat log aktivitas kelas..." />
          </div>
        ) : error && logs.length === 0 ? (
          <div className="p-4">
            <ErrorState error={error} contextLabel="log aktivitas kelas" onRetry={loadLogs} />
          </div>
        ) : visibleLogs.length === 0 ? (
          <div className="p-4">
            <EmptyState
              compact
              icon={Shield}
              title="Belum ada aktivitas tercatat"
              description={
                catFilter === 'all'
                  ? 'Aktivitas penilaian, kelas terjadwal, dan draf AI untuk kelas ini akan muncul di sini.'
                  : 'Tidak ada catatan pada kategori yang dipilih.'
              }
              action={
                catFilter !== 'all'
                  ? { label: 'Tampilkan Semua', onClick: () => setCatFilter('all') }
                  : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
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
