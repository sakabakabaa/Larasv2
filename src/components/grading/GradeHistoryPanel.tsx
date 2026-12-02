import React, { useCallback, useEffect, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';
import { ApiError, AuditEntry, api } from '../../data/api';
import { formatIsoTimestamp } from '../../utils/formatters';
import { EmptyState, ErrorState, LoadingSkeleton } from '../states';
import { useT, type TKey } from '../../i18n';

const ROLE_KEY: Record<string, TKey> = {
  dosen: 'gradeHistory.role.dosen',
  mahasiswa: 'gradeHistory.role.mahasiswa',
  admin: 'gradeHistory.role.admin',
  ai: 'gradeHistory.role.ai',
};

interface GradeHistoryPanelProps {
  submissionId: string;
  refreshKey: number;
}

export const GradeHistoryPanel: React.FC<GradeHistoryPanelProps> = ({
  submissionId,
  refreshKey,
}) => {
  const t = useT();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [entries, setEntries] = useState<AuditEntry[]>([]);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await api.grading.getGradeHistory(submissionId);
    if (res.ok) {
      setEntries(res.data.history ?? []);
    } else {
      setError(res.error);
    }
    setLoading(false);
  }, [submissionId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, refreshKey]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
          <h3 className="text-xs font-bold text-[var(--text-ink)]">{t('gradeHistory.heading')}</h3>
        </div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          aria-label={t('gradeHistory.refreshAria')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {t('gradeHistory.refresh')}
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton variant="list" count={3} />
      ) : error ? (
        <ErrorState
          error={error}
          title={t('gradeHistory.loadFailed')}
          onRetry={() => void loadHistory()}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          title={t('gradeHistory.emptyTitle')}
          description={t('gradeHistory.emptyDescription')}
          icon={History}
        />
      ) : (
        <ol className="space-y-2">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="p-3 rounded-xl bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)] space-y-1"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[var(--text-ink)]">
                  {entry.action}
                </span>
                <span className="text-[10.5px] font-mono text-[var(--text-ink-3)] tabular-nums shrink-0">
                  {formatIsoTimestamp(entry.timestamp)}
                </span>
              </div>
              <p className="text-[11.5px] text-[var(--text-ink-2)] leading-relaxed">
                {entry.details}
              </p>
              <p className="text-[10.5px] text-[var(--text-ink-3)]">
                {t('gradeHistory.by', { name: entry.actorName, role: ROLE_KEY[entry.actorRole] ? t(ROLE_KEY[entry.actorRole]) : entry.actorRole })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
