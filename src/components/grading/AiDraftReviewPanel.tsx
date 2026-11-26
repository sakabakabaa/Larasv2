import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Edit3,
  Flag,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { AIDraftFinding, AnnotationSeverity, Assignment, Submission } from '../../types/lms';
import {
  buildFeedbackFromApprovedFindings,
  computeRubricHash,
  computeSubmissionContentHash,
  countDraftFindings,
  evaluateAiDraftStaleness,
} from '../../shared/gradingRules';
import { formatIsoTimestamp } from '../../utils/formatters';

interface AiDraftReviewPanelProps {
  submission: Submission;
  assignment: Assignment;
  aiBusy: boolean;
  reviewBusy: boolean;
  onGenerateDraft: () => void;
  onReviewFinding: (payload: {
    action: 'approve' | 'edit' | 'reject' | 'approve_all';
    findingId?: string;
    editedComment?: string;
  }) => Promise<void>;
  onApplyApprovedFeedback: (text: string) => void;
  onFlagMissedError: (note: string) => Promise<void>;
}

const SEVERITY_LABEL: Record<AnnotationSeverity, string> = {
  major: 'Mayor',
  minor: 'Minor',
  positive: 'Positif',
};

function severityBadgeClass(severity: AnnotationSeverity): string {
  if (severity === 'major') {
    return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30';
  }
  if (severity === 'positive') {
    return 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30';
  }
  return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30';
}

function statusBadge(status: AIDraftFinding['status']): { label: string; cls: string } {
  switch (status) {
    case 'approved':
      return {
        label: 'Disetujui',
        cls: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30',
      };
    case 'edited':
      return {
        label: 'Diedit',
        cls: 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25',
      };
    case 'rejected':
      return {
        label: 'Ditolak',
        cls: 'bg-[var(--bg-surface-3)] text-[var(--text-ink-3)] border border-[var(--border-subtle)]',
      };
    default:
      return {
        label: 'Menunggu tinjauan',
        cls: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30',
      };
  }
}

export const AiDraftReviewPanel: React.FC<AiDraftReviewPanelProps> = ({
  submission,
  assignment,
  aiBusy,
  reviewBusy,
  onGenerateDraft,
  onReviewFinding,
  onApplyApprovedFeedback,
  onFlagMissedError,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [missedErrorInput, setMissedErrorInput] = useState('');
  const [flagBusy, setFlagBusy] = useState(false);

  const draft = submission.aiDraft;
  const counts = countDraftFindings(draft);

  const staleEval = evaluateAiDraftStaleness({
    draft,
    submissionRevisionCount: submission.revisions.length,
    currentContentHash: computeSubmissionContentHash({
      textResponse: submission.textResponse,
      attachmentText: submission.attachmentText,
      attachmentName: submission.attachmentName,
      linkUrl: submission.linkUrl,
    }),
    currentRubricHash: assignment.rubricHash ?? computeRubricHash(assignment.rubric),
    rubricUpdatedAt: assignment.updatedAt,
  });

  const staleSummary = staleEval.reasons
    .map((r) => {
      if (r === 'rubric_changed') return 'rubrik tugas telah diperbarui';
      if (r === 'text_changed') return 'isi jawaban/lampiran telah berubah';
      if (r === 'revision_changed')
        return `mahasiswa mengirim revisi #${submission.revisions.length} (draf untuk revisi #${draft?.generatedForRevision ?? 0})`;
      return 'waktu draf tidak valid';
    })
    .join('; ');

  const startEdit = (finding: AIDraftFinding) => {
    setEditingId(finding.id);
    setEditValue(finding.editedComment ?? finding.comment);
  };

  const commitEdit = async (findingId: string) => {
    const clean = editValue.trim();
    if (!clean) return;
    await onReviewFinding({ action: 'edit', findingId, editedComment: clean });
    setEditingId(null);
    setEditValue('');
  };

  const handleFlagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const note = missedErrorInput.trim();
    if (!note || flagBusy) return;
    setFlagBusy(true);
    try {
      await onFlagMissedError(note);
      setMissedErrorInput('');
    } finally {
      setFlagBusy(false);
    }
  };

  if (!draft) {
    return (
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">Draf Evaluasi AI</h3>
            <p className="text-xs text-[var(--text-ink-3)] mt-1">
              Buat draf temuan rubrik dari jawaban dan teks lampiran mahasiswa. Semua temuan tetap perlu ditinjau dosen sebelum masuk ke umpan balik mahasiswa.
            </p>
          </div>
          <button
            type="button"
            disabled={aiBusy}
            onClick={onGenerateDraft}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {aiBusy ? 'Membuat draf...' : 'Buat Draf AI'}
          </button>
        </div>
      </div>
    );
  }

  const findings = draft.findings ?? [];
  const acceptedCount = counts.approved + counts.edited;

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">Tinjauan Draf AI</h3>
            {draft.suggestedScore !== undefined && (
              <span className="px-2 py-0.5 rounded bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono text-[11px] tabular-nums">
                Saran: {draft.suggestedScore}/{assignment.points}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 tabular-nums">
            Dibuat {formatIsoTimestamp(draft.generatedAt)} · Revisi #{draft.generatedForRevision} · Meninjau temuan tidak mengubah skor atau status nilai.
          </p>
        </div>
        <button
          type="button"
          disabled={aiBusy}
          onClick={onGenerateDraft}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${aiBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
          {aiBusy ? 'Memperbarui...' : 'Buat Ulang Draf'}
        </button>
      </div>

      {/* Stale Banner */}
      {staleEval.stale && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2 text-xs text-[var(--semantic-warning)]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Draf AI Kedaluwarsa · Penerbitan Diblokir</p>
              <p className="text-[var(--text-ink-2)] mt-0.5">
                Alasan: {staleSummary}. Membuat ulang draf akan menjaga keputusan dosen yang sudah tersimpan.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={aiBusy}
            onClick={onGenerateDraft}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] hover:bg-[var(--semantic-warning-solid-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {aiBusy ? 'Memperbarui...' : 'Perbarui Draf'}
          </button>
        </div>
      )}

      {/* Findings Summary & Bulk Approve */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs">
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span className="text-[var(--text-ink-2)]">
            Total temuan: <strong className="text-[var(--text-ink)]">{counts.total}</strong>
          </span>
          <span className="text-[var(--semantic-warning)]">
            Menunggu: <strong>{counts.pending}</strong>
          </span>
          <span className="text-[var(--semantic-success)]">
            Disetujui: <strong>{counts.approved}</strong>
          </span>
          <span className="text-[var(--brand-text)]">
            Diedit: <strong>{counts.edited}</strong>
          </span>
          <span className="text-[var(--text-ink-3)]">
            Ditolak: <strong>{counts.rejected}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {counts.pending > 0 && (
            <button
              type="button"
              disabled={reviewBusy}
              onClick={() => void onReviewFinding({ action: 'approve_all' })}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Setujui Semua ({counts.pending})
            </button>
          )}
          <button
            type="button"
            disabled={acceptedCount === 0 && !draft.summaryFeedback}
            onClick={() => onApplyApprovedFeedback(buildFeedbackFromApprovedFindings(draft))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-50 whitespace-nowrap"
          >
            Salin ke Umpan Balik ({acceptedCount})
          </button>
        </div>
      </div>

      {/* Findings List */}
      {findings.length === 0 ? (
        <p className="text-xs text-[var(--text-ink-3)]">
          Belum ada temuan terstruktur pada draf ini.
        </p>
      ) : (
        <div className="space-y-2.5">
          {findings.map((finding) => {
            const st = statusBadge(finding.status);
            const isEditing = editingId === finding.id;
            const displayedText =
              finding.status === 'edited' && finding.editedComment
                ? finding.editedComment
                : finding.comment;

            return (
              <div
                key={finding.id}
                className={`p-3 rounded-xl border text-xs space-y-2 transition-colors ${
                  finding.status === 'rejected'
                    ? 'bg-[var(--bg-surface-2)]/60 border-[var(--border-subtle)] opacity-75'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${severityBadgeClass(finding.severity)}`}>
                      {SEVERITY_LABEL[finding.severity]}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>

                  {!isEditing && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() =>
                          void onReviewFinding({ action: 'approve', findingId: finding.id })
                        }
                        aria-label="Setujui temuan"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                          finding.status === 'approved'
                            ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/40 text-[var(--semantic-success)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                        Setujui
                      </button>
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => startEdit(finding)}
                        aria-label="Edit temuan"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <Edit3 className="w-3 h-3" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() =>
                          void onReviewFinding({ action: 'reject', findingId: finding.id })
                        }
                        aria-label="Tolak temuan"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                          finding.status === 'rejected'
                            ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/40 text-[var(--semantic-danger)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                        Tolak
                      </button>
                    </div>
                  )}
                </div>

                {finding.quote && (
                  <p className="font-mono text-[11px] text-[var(--brand-text)] bg-[var(--brand-tint-soft)] px-2.5 py-1.5 rounded-lg border border-[var(--brand-action)]/20">
                    &ldquo;{finding.quote}&rdquo;
                  </p>
                )}

                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-1 rounded-md text-[11px] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={reviewBusy || !editValue.trim()}
                        onClick={() => void commitEdit(finding.id)}
                        className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
                      >
                        Simpan Editan
                      </button>
                    </div>
                  </div>
                ) : (
                  <p
                    className={`text-xs leading-relaxed ${
                      finding.status === 'rejected'
                        ? 'line-through text-[var(--text-ink-3)]'
                        : 'text-[var(--text-ink-2)]'
                    }`}
                  >
                    {displayedText}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Strengths & Improvements */}
      {(draft.strengths.length > 0 || draft.improvements.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30">
            <p className="font-semibold text-[var(--semantic-success)]">Kekuatan Jawaban</p>
            <ul className="mt-1 list-disc list-inside text-[var(--text-ink-2)] space-y-0.5">
              {draft.strengths.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
          <div className="p-3 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30">
            <p className="font-semibold text-[var(--semantic-warning)]">Saran Perbaikan</p>
            <ul className="mt-1 list-disc list-inside text-[var(--text-ink-2)] space-y-0.5">
              {draft.improvements.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Flag Error AI Missed */}
      <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
        <form onSubmit={handleFlagSubmit} className="flex flex-col sm:flex-row gap-2">
          <input
            value={missedErrorInput}
            onChange={(e) => setMissedErrorInput(e.target.value)}
            placeholder="Tandai kesalahan yang terlewat AI (otomatis disimpan ke wawasan tugas)..."
            className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
          />
          <button
            type="submit"
            disabled={flagBusy || !missedErrorInput.trim()}
            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] disabled:opacity-50 whitespace-nowrap"
          >
            <Flag className="w-3.5 h-3.5" aria-hidden="true" />
            {flagBusy ? 'Menyimpan...' : 'Tandai Terlewat AI'}
          </button>
        </form>
        {draft.missedErrors.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {draft.missedErrors.map((me, i) => (
              <span
                key={i}
                className="px-2 py-0.5 rounded bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30 text-[11px]"
              >
                Terlewat AI: {me}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
