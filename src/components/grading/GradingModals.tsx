import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileScan,
  Send,
  Upload,
  X,
} from 'lucide-react';
import type { Assignment, StudentProfile, Submission } from '../../types/lms';
import type { BatchReleaseItemResult, PaperExtractResponse } from '../../data/api';
import { api, generateRequestId } from '../../data/api';
import { countDraftFindings, describeGradingMessage } from '../../shared/gradingRules';
import { useT } from '../../i18n';
import { t as translateNow } from '../../i18n/store';
import { Select } from '../ui/controls';
import { aiPartOfFeedback, splitAiText } from '../../shared/aiComments';

// ==========================================
// 1. PUBLISH CONFIRMATION MODAL (G5)
// ==========================================
interface PublishConfirmModalProps {
  open: boolean;
  mode: 'publish' | 'republish';
  student: StudentProfile;
  assignment: Assignment;
  submission: Submission;
  finalScore: number;
  feedbackPreview: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const PublishConfirmModal: React.FC<PublishConfirmModalProps> = ({
  open,
  mode,
  student,
  assignment,
  submission,
  finalScore,
  feedbackPreview,
  busy,
  onConfirm,
  onClose,
}) => {
  const t = useT();
  if (!open) return null;
  const counts = countDraftFindings(submission.aiDraft);
  const aiText = aiPartOfFeedback(feedbackPreview, submission, [submission.aiDraft]);
  const studentFeedback = splitAiText(feedbackPreview, [aiText]).own;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-confirm-title"
      className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div>
            <h3 id="publish-confirm-title" className="text-base font-semibold text-[var(--text-ink)]">
              {mode === 'republish' ? t('gradingModals.publishTitleRepublish') : t('gradingModals.publishTitle')}
            </h3>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {student.name} (NIM {student.nim}) · {assignment.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('gradingModals.closeDialog')}
            className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
              <p className="text-[11px] uppercase tracking-wider text-[var(--text-ink-3)] font-medium">
                {t('gradingModals.finalScore')}
              </p>
              <p className="text-xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-0.5">
                {finalScore} / {assignment.points}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
              <p className="text-[11px] uppercase tracking-wider text-[var(--text-ink-3)] font-medium">
                {t('gradingModals.aiFindings')}
              </p>
              <p className="text-xs text-[var(--text-ink-2)] tabular-nums mt-1">
                {t('gradingModals.approvedLabel')} <strong>{counts.approved}</strong> · {t('gradingModals.editedLabel')} <strong>{counts.edited}</strong> · {t('gradingModals.rejectedLabel')}{' '}
                <strong>{counts.rejected}</strong>
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[var(--text-ink-2)]">
              {t('gradingModals.feedbackPreview')}
            </p>
            <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] whitespace-pre-wrap max-h-44 overflow-y-auto leading-relaxed">
              {studentFeedback || t('gradingModals.feedbackEmpty')}
            </div>
          </div>

          <p className="text-xs text-[var(--text-ink-3)]">
            {t('gradingModals.publishNote')}
          </p>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {busy
              ? t('gradingModals.publishing')
              : mode === 'republish'
              ? t('gradingModals.republishNow')
              : t('gradingModals.publishNow')}
          </button>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 2. BULK PUBLISH ALL READY MODAL (G4)
// ==========================================
interface BulkPublishModalProps {
  open: boolean;
  readyCount: number;
  pendingFindingsSubmissionsCount: number;
  totalPendingFindings: number;
  busy: boolean;
  studentNameById: Map<string, string>;
  lastResult: {
    count: number;
    skippedCount: number;
    failedCount: number;
    capped: boolean;
    results: BatchReleaseItemResult[];
  } | null;
  onConfirm: (approvePendingFindings: boolean) => void;
  onClose: () => void;
}

export const BulkPublishModal: React.FC<BulkPublishModalProps> = ({
  open,
  readyCount,
  pendingFindingsSubmissionsCount,
  totalPendingFindings,
  busy,
  studentNameById,
  lastResult,
  onConfirm,
  onClose,
}) => {
  const [approvePending, setApprovePending] = useState(false);
  const t = useT();

  if (!open) return null;

  const localizeBulkReason = (reason: string): string => {
    const direct = describeGradingMessage(reason);
    if (direct) return t(`grading.issue.${direct.code}`, direct.params);
    if (reason.includes('; ')) {
      return reason
        .split('; ')
        .map((part) => {
          const match = describeGradingMessage(part);
          return match ? t(`grading.issue.${match.code}`, match.params) : part;
        })
        .join('; ');
    }
    return reason;
  };

  const targetCount = approvePending
    ? readyCount + pendingFindingsSubmissionsCount
    : readyCount;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-publish-title"
      className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div>
            <h3 id="bulk-publish-title" className="text-base font-semibold text-[var(--text-ink)]">
              {t('gradingModals.bulkTitle')}
            </h3>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {t('gradingModals.bulkSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('gradingModals.closeDialog')}
            className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {lastResult ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-lg bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30">
                  <p className="text-lg font-mono font-semibold text-[var(--semantic-success)] tabular-nums">
                    {lastResult.count}
                  </p>
                  <p className="text-[11px] text-[var(--semantic-success)]">{t('gradingModals.result.published')}</p>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                    {lastResult.skippedCount}
                  </p>
                  <p className="text-[11px] text-[var(--text-ink-3)]">{t('gradingModals.result.skipped')}</p>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30">
                  <p className="text-lg font-mono font-semibold text-[var(--semantic-danger)] tabular-nums">
                    {lastResult.failedCount}
                  </p>
                  <p className="text-[11px] text-[var(--semantic-danger)]">{t('gradingModals.result.failed')}</p>
                </div>
              </div>
              {lastResult.capped && (
                <p className="text-xs text-[var(--semantic-warning)]">
                  {t('gradingModals.bulkCapped')}
                </p>
              )}
              {lastResult.results.length > 0 && (
                <div className="max-h-52 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                  {lastResult.results.map((item) => (
                    <div
                      key={item.submissionId}
                      className="px-3 py-2 flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--text-ink)] truncate">
                          {studentNameById.get(item.studentId) ?? item.studentId}
                        </p>
                        {item.reason && (
                          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                            {localizeBulkReason(item.reason)}
                          </p>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${
                          item.status === 'released'
                            ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                            : item.status === 'failed'
                            ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                            : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-3)]'
                        }`}
                      >
                        {item.status === 'released'
                          ? t('gradingModals.result.statusReleased')
                          : item.status === 'failed'
                          ? t('gradingModals.result.failed')
                          : t('gradingModals.result.skipped')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs space-y-1">
                <p className="text-[var(--text-ink)] font-medium tabular-nums">
                  {t('gradingModals.readyNow')} <strong>{readyCount}</strong>
                </p>
                <p className="text-[var(--text-ink-3)]">
                  {t('gradingModals.bulkOneFailure')}
                </p>
                <p className="text-[var(--text-ink-3)]">{t('grading.aiCommentHidden')}</p>
              </div>

              {pendingFindingsSubmissionsCount > 0 && (
                <div className="p-3.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 space-y-2.5 text-xs">
                  <div className="flex items-start gap-2 text-[var(--semantic-warning)]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">
                        {t('gradingModals.pendingSummary', { submissions: pendingFindingsSubmissionsCount, findings: totalPendingFindings })}
                      </p>
                      <p className="text-[var(--text-ink-2)] mt-0.5">
                        {t('gradingModals.pendingExplain')}
                      </p>
                    </div>
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer text-[var(--text-ink)] font-medium">
                    <input
                      type="checkbox"
                      checked={approvePending}
                      onChange={(e) => setApprovePending(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      {t('gradingModals.autoApprove', { findings: totalPendingFindings, submissions: pendingFindingsSubmissionsCount })}
                    </span>
                  </label>
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
          >
            {lastResult ? t('common.close') : t('common.cancel')}
          </button>
          {!lastResult && (
            <button
              type="button"
              disabled={busy || targetCount === 0}
              onClick={() => onConfirm(approvePending)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              {busy ? t('gradingModals.publishing') : t('gradingModals.publishCount', { count: targetCount })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 3. UNSAVED CHANGES GUARD MODAL (G3)
// ==========================================
interface UnsavedChangesModalProps {
  open: boolean;
  saving: boolean;
  onDiscard: () => void;
  onSaveAndSwitch: () => void;
  onCancel: () => void;
}

export const UnsavedChangesModal: React.FC<UnsavedChangesModalProps> = ({
  open,
  saving,
  onDiscard,
  onSaveAndSwitch,
  onCancel,
}) => {
  const t = useT();
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-guard-title"
      className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-[var(--semantic-warning)] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h3 id="unsaved-guard-title" className="text-sm font-semibold text-[var(--text-ink)]">
              {t('gradingModals.unsavedTitle')}
            </h3>
            <p className="text-xs text-[var(--text-ink-2)] mt-1">
              {t('gradingModals.unsavedBody')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
          >
            {t('gradingModals.stayHere')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onDiscard}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]"
          >
            {t('gradingModals.discardChanges')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSaveAndSwitch}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            {saving ? t('common.saving') : t('gradingModals.saveAndSwitch')}
          </button>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 4. REAL PAPER EXTRACTION MODAL (G4)
// ==========================================
interface PaperExtractModalProps {
  open: boolean;
  assignment: Assignment | null;
  enrolledStudents: StudentProfile[];
  onSubmitPaper: (payload: {
    assignmentId: string;
    studentId: string;
    textResponse: string;
    attachmentName: string;
    attachmentContentBase64?: string;
    attachmentMimeType?: string;
  }) => Promise<void>;
  onClose: () => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error(translateNow('gradingModals.paper.readFailed')));
    reader.readAsDataURL(file);
  });
}

export const PaperExtractModal: React.FC<PaperExtractModalProps> = ({
  open,
  assignment,
  enrolledStudents,
  onSubmitPaper,
  onClose,
}) => {
  const [fileName, setFileName] = useState('');
  const [mimeType, setMimeType] = useState<string | undefined>(undefined);
  const [contentBase64, setContentBase64] = useState<string | undefined>(undefined);
  const [extractedText, setExtractedText] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [extractResult, setExtractResult] = useState<PaperExtractResponse | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const t = useT();

  if (!open || !assignment) return null;

  const runExtraction = async (params: {
    fileName: string;
    mimeType?: string;
    contentBase64?: string;
    rawText?: string;
  }) => {
    setExtracting(true);
    setExtractError(null);
    const res = await api.assignments.extractPaper(assignment.id, params, generateRequestId());
    setExtracting(false);
    if (!res.ok) {
      setExtractError(res.error.message || t('gradingModals.paper.extractFailed'));
      return;
    }
    setExtractResult(res.data);
    setExtractedText(res.data.extractedText);
    if (res.data.matchStatus === 'matched' && res.data.matchedStudent) {
      setSelectedStudentId(res.data.matchedStudent.id);
    } else {
      // Ambiguous or unmatched: do not auto-assign
      setSelectedStudentId('');
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setMimeType(file.type || undefined);
    try {
      const b64 = await readFileAsBase64(file);
      setContentBase64(b64);
      await runExtraction({
        fileName: file.name,
        mimeType: file.type || undefined,
        contentBase64: b64,
      });
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : t('gradingModals.paper.readFailed'));
    }
  };

  const handleMatchFromPastedText = async () => {
    if (!extractedText.trim()) return;
    await runExtraction({
      fileName: fileName || 'lembar_kertas.txt',
      rawText: extractedText,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId || !extractedText.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSubmitPaper({
        assignmentId: assignment.id,
        studentId: selectedStudentId,
        textResponse: extractedText.trim(),
        attachmentName: fileName || 'lembar_kertas.txt',
        attachmentContentBase64: contentBase64,
        attachmentMimeType: mimeType,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="paper-extract-title"
      className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileScan className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
            <div>
              <h3 id="paper-extract-title" className="text-base font-semibold text-[var(--text-ink)]">
                {t('gradingModals.paper.title')}
              </h3>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">{assignment.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('gradingModals.closeDialog')}
            className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
              {t('gradingModals.paper.uploadLabel')}
            </label>
            <label className="flex items-center justify-center gap-2 px-4 py-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] cursor-pointer text-xs text-[var(--text-ink-2)]">
              <Upload className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
              <span>
                {extracting
                  ? t('gradingModals.paper.extracting')
                  : fileName || t('gradingModals.paper.chooseFile')}
              </span>
              <input
                type="file"
                accept=".txt,.md,.pdf,.png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
              />
            </label>
          </div>

          {extractError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)]"
            >
              {extractError}
            </div>
          )}

          {extractResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                extractResult.matchStatus === 'matched'
                  ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/30 text-[var(--semantic-success)]'
                  : 'bg-[var(--semantic-warning-tint)] border-[var(--semantic-warning)]/35 text-[var(--semantic-warning)]'
              }`}
            >
              {extractResult.matchStatus === 'matched' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div>
                <p className="font-semibold">
                  {extractResult.matchStatus === 'matched' && extractResult.matchedStudent
                    ? t('gradingModals.paper.matchedAuto', { name: extractResult.matchedStudent.name, nim: extractResult.matchedStudent.nim })
                    : extractResult.matchStatus === 'ambiguous'
                    ? t('gradingModals.paper.ambiguous')
                    : t('gradingModals.paper.noMatch')}
                </p>
                {extractResult.skippedReason && (
                  <p className="text-[var(--text-ink-2)] mt-0.5">{extractResult.skippedReason}</p>
                )}
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                  {t('gradingModals.paper.method', { method: extractResult.method === 'ai_ocr' ? t('gradingModals.paper.methodOcr') : t('gradingModals.paper.methodText') })}
                </p>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-[var(--text-ink-2)]">
                {t('gradingModals.paper.extractedLabel')}
              </label>
              <button
                type="button"
                disabled={extracting || !extractedText.trim()}
                onClick={() => void handleMatchFromPastedText()}
                className="text-[11px] font-medium text-[var(--brand-text)] hover:underline disabled:opacity-50"
              >
                {t('gradingModals.paper.matchFromText')}
              </button>
            </div>
            <textarea
              required
              rows={5}
              value={extractedText}
              onChange={(e) => setExtractedText(e.target.value)}
              placeholder={t('gradingModals.paper.textPlaceholder')}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs text-[var(--text-ink)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('gradingModals.paper.studentLabel')}
            </label>
            <Select
              required
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)]"
            >
              <option value="">{t('gradingModals.paper.studentPlaceholder')}</option>
              {enrolledStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (NIM {s.nim})
                </option>
              ))}
            </Select>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedStudentId || !extractedText.trim()}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              {submitting ? t('gradingModals.paper.submitting') : t('gradingModals.paper.submit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
