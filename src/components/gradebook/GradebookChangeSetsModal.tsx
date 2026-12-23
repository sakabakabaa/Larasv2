import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  GitPullRequest,
  History,
  RotateCcw,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import type { GradebookChangeSet, GradebookEvent } from '../../types/lms';
import { getApi, generateRequestId } from '../../data/api';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';

interface GradebookChangeSetsModalProps {
  open: boolean;
  courseId: string;
  onClose: () => void;
  onEntriesChanged: () => Promise<void>;
}

type ModalTab = 'change_sets' | 'events';

function formatScoreCell(
  score: number | null,
  status: string,
  existed = true
): string {
  if (!existed && score === null && status === 'normal') return '—';
  if (status === 'excused') return 'Excused';
  if (status === 'missing') return `${score ?? 0} (M)`;
  return score !== null && score !== undefined ? String(score) : '—';
}

export const GradebookChangeSetsModal: React.FC<GradebookChangeSetsModalProps> = ({
  open,
  courseId,
  onClose,
  onEntriesChanged,
}) => {
  const t = useT();
  const { pushToast } = useLMS();
  const [activeTab, setActiveTab] = useState<ModalTab>('change_sets');
  const [changeSets, setChangeSets] = useState<GradebookChangeSet[]>([]);
  const [events, setEvents] = useState<GradebookEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const api = getApi();
    const [csRes, evRes] = await Promise.all([
      api.gradebook.listChangeSets(courseId),
      api.gradebook.listEvents(courseId, 100),
    ]);
    if (csRes.ok) setChangeSets(csRes.data.changeSets);
    else setErrorMsg(csRes.error.message);
    if (evRes.ok) setEvents(evRes.data.events);
    setLoading(false);
  }, [courseId]);

  useEffect(() => {
    if (!open) return;
    void loadData();
  }, [open, loadData]);

  const handleAction = async (
    cs: GradebookChangeSet,
    action: 'submit' | 'approve' | 'reject' | 'revert'
  ) => {
    setBusyId(cs.id);
    setErrorMsg(null);
    const api = getApi();
    const reqId = generateRequestId();
    try {
      if (action === 'submit') {
        const res = await api.gradebook.submitChangeSet(courseId, cs.id, reqId);
        if (!res.ok) {
          setErrorMsg(res.error.message);
          return;
        }
        pushToast(t('gradebook.changeSet.toastSubmitted'), 'success');
      } else if (action === 'approve') {
        const res = await api.gradebook.approveChangeSet(courseId, cs.id, reqId);
        if (!res.ok) {
          setErrorMsg(res.error.message);
          return;
        }
        await onEntriesChanged();
        pushToast(t('gradebook.changeSet.toastApproved'), 'success');
      } else if (action === 'reject') {
        const res = await api.gradebook.rejectChangeSet(courseId, cs.id, undefined, reqId);
        if (!res.ok) {
          setErrorMsg(res.error.message);
          return;
        }
        pushToast(t('gradebook.changeSet.toastRejected'), 'info');
      } else if (action === 'revert') {
        const res = await api.gradebook.revertChangeSet(courseId, cs.id, reqId);
        if (!res.ok) {
          setErrorMsg(res.error.message);
          return;
        }
        await onEntriesChanged();
        const kept = res.data.skipped ?? [];
        pushToast(
          kept.length > 0
            ? `${t('gradebook.changeSet.toastReverted')} ${t('aiStudio.undo.skipped', { names: kept.join(', ') })}`
            : t('gradebook.changeSet.toastReverted'),
          'info'
        );
      }
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const statusTone = (status: GradebookChangeSet['status']) => {
    switch (status) {
      case 'applied':
        return 'text-[var(--semantic-success)] border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)]';
      case 'pending_approval':
        return 'text-[var(--brand-text)] border-[var(--brand-action)]/30 bg-[var(--brand-tint)]';
      case 'rejected':
        return 'text-[var(--semantic-danger)] border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)]';
      case 'reverted':
        return 'text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning-tint)]';
      default:
        return 'text-[var(--text-ink-2)] border-[var(--border-subtle)] bg-[var(--bg-surface-2)]';
    }
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabelledBy="gb-changesets-modal-title"
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2">
          <GitPullRequest className="w-4 h-4 text-[var(--brand-text)]" />
          <h3 id="gb-changesets-modal-title" className="text-sm font-semibold text-[var(--text-ink)]">
            {t('gradebook.changeSet.modalTitle')}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 px-5 pt-3 border-b border-[var(--border-subtle)] text-xs">
        <button
          type="button"
          onClick={() => setActiveTab('change_sets')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 font-medium transition-colors ${
            activeTab === 'change_sets'
              ? 'border-[var(--brand-action)] text-[var(--brand-text)]'
              : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
          }`}
        >
          <GitPullRequest className="w-3.5 h-3.5" />
          {t('gradebook.changeSet.tabChangeSets')}
          <span className="font-mono text-[11px] opacity-75">({changeSets.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('events')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 font-medium transition-colors ${
            activeTab === 'events'
              ? 'border-[var(--brand-action)] text-[var(--brand-text)]'
              : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          {t('gradebook.eventLog.tabTitle')}
          <span className="font-mono text-[11px] opacity-75">({events.length})</span>
        </button>
      </div>

      {/* Body */}
      <div className="p-5 overflow-y-auto flex-1 space-y-3">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] px-3 py-2 text-xs text-[var(--semantic-danger)]"
          >
            {errorMsg}
          </div>
        )}

        {loading ? (
          <p className="text-xs text-[var(--text-ink-3)] py-6 text-center">
            {t('common.loading')}
          </p>
        ) : activeTab === 'change_sets' ? (
          changeSets.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <p className="text-sm font-medium text-[var(--text-ink)]">
                {t('gradebook.changeSet.emptyTitle')}
              </p>
              <p className="text-xs text-[var(--text-ink-3)] max-w-md mx-auto">
                {t('gradebook.changeSet.emptyDesc')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {changeSets.map((cs) => {
                const isBusy = busyId === cs.id;
                return (
                  <div
                    key={cs.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                            {cs.title}
                          </h4>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${statusTone(cs.status)}`}
                          >
                            {t(`gradebook.changeSet.status.${cs.status}`)}
                          </span>
                        </div>
                        {cs.reason && (
                          <p className="text-xs text-[var(--text-ink-2)] mt-1">{cs.reason}</p>
                        )}
                        <p className="text-[11px] text-[var(--text-ink-3)] mt-1 font-mono tabular-nums">
                          {t('gradebook.changeSet.metaCreated', {
                            author: cs.createdByName || '—',
                            date: new Date(cs.createdAt).toLocaleString(),
                          })}
                          {cs.reviewedByName && cs.reviewedAt
                            ? ` · ${t('gradebook.changeSet.metaReviewed', {
                                reviewer: cs.reviewedByName,
                                date: new Date(cs.reviewedAt).toLocaleString(),
                              })}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        {cs.status === 'draft' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(cs, 'submit')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                          >
                            <Send className="w-3 h-3" />
                            {t('gradebook.changeSet.submitBtn')}
                          </button>
                        )}
                        {(cs.status === 'pending_approval' || cs.status === 'draft') && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(cs, 'approve')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
                            >
                              <Check className="w-3 h-3" />
                              {t('gradebook.changeSet.approveBtn')}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(cs, 'reject')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-50"
                            >
                              <XCircle className="w-3 h-3" />
                              {t('gradebook.changeSet.rejectBtn')}
                            </button>
                          </>
                        )}
                        {cs.status === 'applied' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(cs, 'revert')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {t('gradebook.changeSet.revertBtn')}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Itemized Before -> After Table */}
                    <div className="rounded-lg border border-[var(--border-subtle)] overflow-hidden">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)]">
                            <th className="py-1.5 px-3 font-medium">
                              {t('courseGrades.colStudent')}
                            </th>
                            <th className="py-1.5 px-3 font-medium">
                              {t('gradebook.changeSet.colComponent')}
                            </th>
                            <th className="py-1.5 px-3 font-medium text-right">
                              {t('gradebook.changeSet.colBefore')}
                            </th>
                            <th className="py-1.5 px-3 font-medium text-right">
                              {t('gradebook.changeSet.colAfter')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {cs.items.map((item, idx) => (
                            <tr key={`${cs.id}-${item.columnId}-${item.studentId}-${idx}`}>
                              <td className="py-1.5 px-3 text-[var(--text-ink)] font-medium">
                                {item.studentName || item.studentId}
                              </td>
                              <td className="py-1.5 px-3 text-[var(--text-ink-2)]">
                                {item.columnTitle || item.columnId}
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[var(--text-ink-3)]">
                                {formatScoreCell(
                                  item.before.score,
                                  item.before.status,
                                  item.before.existed
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono tabular-nums font-semibold text-[var(--brand-text)]">
                                {formatScoreCell(item.after.score, item.after.status, true)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : events.length === 0 ? (
          <p className="text-xs text-[var(--text-ink-3)] py-8 text-center">
            {t('gradebook.eventLog.empty')}
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
            {events.map((ev) => (
              <div key={ev.id} className="px-4 py-3 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="text-[var(--text-ink)]">{ev.summary}</p>
                  <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                    {ev.actorName || ev.actorRole} · <span className="font-mono">{ev.eventType}</span>
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-[var(--text-ink-3)] shrink-0">
                  <Clock className="w-3 h-3" />
                  {new Date(ev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </AnimatedModal>
  );
};
