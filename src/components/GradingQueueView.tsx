import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  Lock,
  MessageSquarePlus,
  Send,
  Sparkles,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { ApiError, api, generateRequestId, unwrapResult } from '../data/api';
import { isAiDraftStale } from '../utils/formatters';
import { EmptyState, ErrorState } from './states';

interface GradingQueueViewProps {
  initialCourseId?: string;
  initialAssignmentId?: string;
  initialSubmissionId?: string;
}

type PendingPublishAction =
  | {
      kind: 'grade_release';
      submissionId: string;
      score: number;
      rubricScores: Record<string, number>;
      feedback: string;
      requestId: string;
    }
  | {
      kind: 'release';
      submissionId: string;
      requestId: string;
    }
  | {
      kind: 'batch';
      courseId?: string;
      requestId: string;
    };

export const GradingQueueView: React.FC<GradingQueueViewProps> = ({
  initialCourseId,
  initialAssignmentId,
  initialSubmissionId,
}) => {
  const {
    courses,
    assignments,
    submissions,
    students,
    getNeedsGradingQueue,
    gradeSubmission,
    releaseSubmission,
    releaseBatchForCourseOrAssignment,
    addSubmissionAnnotation,
    setSubmissionAIDraft,
    flagAIMissedError,
    pushToast,
  } = useLMS();

  const [courseFilter, setCourseFilter] = useState<string>(initialCourseId ?? 'all');
  const [groupBy, setGroupBy] = useState<'course' | 'assignment'>('assignment');

  const queue = useMemo(() => {
    const base = getNeedsGradingQueue(
      courseFilter === 'all' ? undefined : courseFilter,
      initialAssignmentId
    );
    return base;
  }, [getNeedsGradingQueue, courseFilter, initialAssignmentId]);

  const [selectedId, setSelectedId] = useState<string>(
    initialSubmissionId ?? queue[0]?.id ?? ''
  );

  const selectedSub =
    submissions.find((s) => s.id === selectedId) ?? queue[0] ?? null;
  const selectedAsg = selectedSub
    ? assignments.find((a) => a.id === selectedSub.assignmentId)
    : null;
  const selectedStudent = selectedSub
    ? students.find((s) => s.id === selectedSub.studentId)
    : null;
  const selectedCourse = selectedSub
    ? courses.find((c) => c.id === selectedSub.courseId)
    : null;

  // Local grading draft state
  const [rubricScores, setRubricScores] = useState<Record<string, number>>({});
  const [score, setScore] = useState<number>(0);
  const [feedback, setFeedback] = useState<string>('');
  const [annQuote, setAnnQuote] = useState('');
  const [annComment, setAnnComment] = useState('');
  const [missedErrorInput, setMissedErrorInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<ApiError | null>(null);
  const pendingPublishRef = useRef<PendingPublishAction | null>(null);

  useEffect(() => {
    if (!selectedSub || !selectedAsg) return;
    const initRubric: Record<string, number> = {};
    for (const c of selectedAsg.rubric) {
      initRubric[c.id] = selectedSub.rubricScores?.[c.id] ?? c.levels[1]?.points ?? Math.round(c.maxPoints * 0.8);
    }
    setRubricScores(initRubric);
    const sum = Object.values(initRubric).reduce((a, b) => a + b, 0);
    setScore(selectedSub.score ?? sum);
    setFeedback(selectedSub.feedback ?? selectedSub.aiDraft?.summaryFeedback ?? '');
    setPublishError(null);
  }, [selectedSub?.id]);

  const selectedIsStale = selectedSub ? isAiDraftStale(selectedSub) : false;

  const unreleasedDrafts = useMemo(
    () =>
      submissions.filter(
        (s) =>
          s.status === 'graded' &&
          !s.released &&
          (courseFilter === 'all' || s.courseId === courseFilter)
      ),
    [submissions, courseFilter]
  );
  const unreleasedCount = unreleasedDrafts.length;
  const staleInBatchCount = useMemo(
    () => unreleasedDrafts.filter((s) => isAiDraftStale(s)).length,
    [unreleasedDrafts]
  );

  const groupedQueue = useMemo(() => {
    const map = new Map<string, typeof queue>();
    for (const sub of queue) {
      const key =
        groupBy === 'course'
          ? courses.find((c) => c.id === sub.courseId)?.code ?? sub.courseId
          : assignments.find((a) => a.id === sub.assignmentId)?.title ?? sub.assignmentId;
      const list = map.get(key) ?? [];
      list.push(sub);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [queue, groupBy, courses, assignments]);

  const handleSelectRubricLevel = (critId: string, pts: number) => {
    const next = { ...rubricScores, [critId]: pts };
    setRubricScores(next);
    setScore(Object.values(next).reduce((a, b) => a + b, 0));
  };

  const handleGenerateAiDraft = async () => {
    if (!selectedSub || !selectedAsg) return;
    setAiBusy(true);
    try {
      const rubricSummary = selectedAsg.rubric
        .map((r) => `${r.title} (${r.maxPoints} pts)`)
        .join(', ');
      const data = unwrapResult(
        await api.ai.draftEvaluation(
          {
            assignmentTitle: selectedAsg.title,
            maxPoints: selectedAsg.points,
            rubricSummary,
            studentName: selectedStudent?.name,
            submissionText:
              selectedSub.textResponse ||
              `Attachment submitted: ${selectedSub.attachmentName || 'file'}`,
          },
          generateRequestId()
        )
      );
      const parsed = JSON.parse(data.output) as {
        suggestedScore: number;
        summaryFeedback: string;
        strengths: string[];
        improvements: string[];
        annotations: { quote: string; comment: string }[];
      };
      setSubmissionAIDraft(selectedSub.id, {
        generatedAt: new Date().toISOString(),
        generatedForRevision: selectedSub.revisions.length,
        suggestedScore: Math.min(selectedAsg.points, Math.max(0, parsed.suggestedScore)),
        summaryFeedback: parsed.summaryFeedback,
        strengths: parsed.strengths ?? [],
        improvements: parsed.improvements ?? [],
        annotations: parsed.annotations ?? [],
        approved: false,
        missedErrors: [],
      });
      setScore(Math.min(selectedAsg.points, Math.max(0, parsed.suggestedScore)));
      setFeedback(parsed.summaryFeedback);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Gagal membuat draf evaluasi AI.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const executePublishAction = async (action: PendingPublishAction) => {
    setPublishing(true);
    setPublishError(null);
    pendingPublishRef.current = action;

    if (action.kind === 'grade_release') {
      const res = await gradeSubmission(
        action.submissionId,
        action.score,
        action.rubricScores,
        action.feedback,
        true,
        action.requestId
      );
      setPublishing(false);
      if (res.ok) {
        pendingPublishRef.current = null;
        const nextItem = queue.find((q) => q.id !== action.submissionId);
        if (nextItem) setSelectedId(nextItem.id);
      } else {
        setPublishError(res.error);
      }
      return;
    }

    if (action.kind === 'release') {
      const res = await releaseSubmission(action.submissionId, action.requestId);
      setPublishing(false);
      if (res.ok) {
        pendingPublishRef.current = null;
        const nextItem = queue.find((q) => q.id !== action.submissionId);
        if (nextItem) setSelectedId(nextItem.id);
      } else {
        setPublishError(res.error);
      }
      return;
    }

    const res = await releaseBatchForCourseOrAssignment(action.courseId, undefined, action.requestId);
    setPublishing(false);
    if (res.ok) {
      pendingPublishRef.current = null;
    } else {
      setPublishError(res.error);
    }
  };

  const handleSave = async (releaseNow: boolean) => {
    if (!selectedSub || publishing) return;
    if (releaseNow && selectedIsStale) {
      pushToast('Perbarui draf AI sebelum menerbitkan nilai.', 'error');
      return;
    }
    if (!releaseNow) {
      setPublishing(true);
      setPublishError(null);
      const res = await gradeSubmission(selectedSub.id, score, rubricScores, feedback, false);
      setPublishing(false);
      if (!res.ok) {
        setPublishError(res.error);
      }
      return;
    }
    const action: PendingPublishAction = {
      kind: 'grade_release',
      submissionId: selectedSub.id,
      score,
      rubricScores,
      feedback,
      requestId:
        pendingPublishRef.current?.kind === 'grade_release' &&
        pendingPublishRef.current.submissionId === selectedSub.id
          ? pendingPublishRef.current.requestId
          : generateRequestId(),
    };
    await executePublishAction(action);
  };

  const handleReleaseExisting = async () => {
    if (!selectedSub || publishing) return;
    if (selectedIsStale) {
      pushToast('Perbarui draf AI sebelum menerbitkan nilai.', 'error');
      return;
    }
    const action: PendingPublishAction = {
      kind: 'release',
      submissionId: selectedSub.id,
      requestId:
        pendingPublishRef.current?.kind === 'release' &&
        pendingPublishRef.current.submissionId === selectedSub.id
          ? pendingPublishRef.current.requestId
          : generateRequestId(),
    };
    await executePublishAction(action);
  };

  const handleBatchPublish = async () => {
    if (publishing || staleInBatchCount > 0) return;
    const cFilter = courseFilter === 'all' ? undefined : courseFilter;
    const action: PendingPublishAction = {
      kind: 'batch',
      courseId: cFilter,
      requestId:
        pendingPublishRef.current?.kind === 'batch' &&
        pendingPublishRef.current.courseId === cFilter
          ? pendingPublishRef.current.requestId
          : generateRequestId(),
    };
    await executePublishAction(action);
  };

  const handleRetryPublish = async () => {
    if (!pendingPublishRef.current || publishing) return;
    await executePublishAction(pendingPublishRef.current);
  };

  const handleAddAnnotation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSub || !annQuote.trim() || !annComment.trim()) return;
    addSubmissionAnnotation(selectedSub.id, annQuote.trim(), annComment.trim());
    setAnnQuote('');
    setAnnComment('');
  };

  const handleFlagMissedError = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSub || !missedErrorInput.trim()) return;
    flagAIMissedError(selectedSub.id, missedErrorInput.trim());
    setMissedErrorInput('');
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-6 space-y-5">
      {/* Top Toolbar */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[var(--text-ink)] tracking-tight">
            Grading Queue (Penilaian)
          </h1>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5 tabular-nums">
            {queue.length} item(s) in queue · {unreleasedCount} graded draft(s) ready for release
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
          >
            <option value="all">All courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setGroupBy('assignment')}
              className={`px-2.5 py-1 rounded-md font-medium ${
                groupBy === 'assignment' ? 'bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)]' : 'text-[var(--text-ink-2)]'
              }`}
            >
              By Assignment
            </button>
            <button
              type="button"
              onClick={() => setGroupBy('course')}
              className={`px-2.5 py-1 rounded-md font-medium ${
                groupBy === 'course' ? 'bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)]' : 'text-[var(--text-ink-2)]'
              }`}
            >
              By Course
            </button>
          </div>

          {unreleasedCount > 0 && (
            <button
              type="button"
              disabled={publishing || staleInBatchCount > 0}
              title={
                staleInBatchCount > 0
                  ? `${staleInBatchCount} draf AI kedaluwarsa harus diperbarui sebelum terbit massal.`
                  : 'Terbitkan semua nilai yang sudah dinilai'
              }
              onClick={handleBatchPublish}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {staleInBatchCount > 0 ? (
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Terbitkan Massal ({unreleasedCount})
            </button>
          )}
        </div>
      </header>

      {publishError && (
        <ErrorState
          error={publishError}
          title="Gagal menerbitkan nilai ke mahasiswa"
          onRetry={handleRetryPublish}
        />
      )}

      {queue.length === 0 ? (
        <EmptyState
          title="Antrean penilaian kosong"
          description="Semua pengumpulan tugas pada filter ini sudah selesai dinilai dan diterbitkan ke mahasiswa."
          icon={CheckCircle2}
          action={
            courseFilter !== 'all'
              ? { label: 'Tampilkan semua kelas', onClick: () => setCourseFilter('all') }
              : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Queue Rail */}
          <aside className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
            <div className="divide-y divide-[var(--border-subtle)] max-h-[75vh] overflow-y-auto">
              {groupedQueue.map(([groupName, items]) => (
                <div key={groupName}>
                  <div className="px-4 py-2 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                    {groupName} ({items.length})
                  </div>
                  {items.map((sub) => {
                    const stu = students.find((s) => s.id === sub.studentId);
                    const asg = assignments.find((a) => a.id === sub.assignmentId);
                    const stale = isAiDraftStale(sub);
                    const isSelected = selectedSub?.id === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setSelectedId(sub.id)}
                        className={`w-full text-left px-4 py-3 border-b border-[var(--border-subtle)] last:border-b-0 transition-colors ${
                          isSelected ? 'bg-[var(--brand-tint-soft)]' : 'hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                            {stu?.name}
                          </p>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${
                              sub.status === 'graded'
                                ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                                : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            }`}
                          >
                            {sub.status === 'graded' ? 'Draf Nilai' : 'Dikumpulkan'}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                          {asg?.title} · NIM {stu?.nim}
                        </p>
                        {stale && (
                          <span className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 text-[11px] text-[var(--semantic-warning)] font-semibold">
                            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                            Draf AI kedaluwarsa (penerbitan diblokir)
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </aside>

          {/* Right Grading Workspace */}
          {selectedSub && selectedAsg && selectedStudent && (
            <section className="lg:col-span-8 space-y-5">
              {/* Stale AI Draft Warning */}
              {selectedIsStale && (
                <div
                  role="alert"
                  className="p-4 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 text-xs text-[var(--semantic-warning)]">
                    <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Draf AI Kedaluwarsa · Penerbitan Nilai Diblokir</p>
                      <p className="mt-0.5 text-[var(--text-ink-2)]">
                        Draf AI ini dibuat untuk revisi #{selectedSub.aiDraft?.generatedForRevision}, tetapi mahasiswa mengunggah revisi #{selectedSub.revisions.length}. Perbarui draf AI terlebih dahulu sebelum menerbitkan nilai.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={handleGenerateAiDraft}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] hover:bg-[var(--semantic-warning-solid-hover)] whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {aiBusy ? 'Memperbarui draf...' : 'Perbarui Draf AI'}
                  </button>
                </div>
              )}

              {/* Student Submission Viewer + Annotations */}
              <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                  <div>
                    <p className="text-xs font-mono text-[var(--text-ink-3)]">
                      {selectedCourse?.code} · {selectedAsg.title} · Revision #{selectedSub.revisions.length || 1}
                    </p>
                    <h2 className="text-base font-semibold text-[var(--text-ink)] mt-0.5">
                      {selectedStudent.name} (NIM {selectedStudent.nim})
                    </h2>
                  </div>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={handleGenerateAiDraft}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25/80 hover:bg-[var(--brand-tint)] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiBusy ? 'Drafting Evaluation...' : 'AI Draft Evaluation'}
                  </button>
                </div>

                <div className="p-4 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                  {selectedSub.textResponse || `Submitted attachment: ${selectedSub.attachmentName}`}
                </div>

                {/* Inline Text Annotations */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-[var(--text-ink-2)]">
                    Text Annotations ({selectedSub.annotations.length})
                  </p>
                  {selectedSub.annotations.map((ann) => (
                    <div key={ann.id} className="p-2.5 rounded-lg bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25 text-xs">
                      <span className="font-mono text-[var(--brand-text)]">&ldquo;{ann.quote}&rdquo;</span>
                      <p className="text-[var(--text-ink-2)] mt-0.5">{ann.comment}</p>
                    </div>
                  ))}
                  <form onSubmit={handleAddAnnotation} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      value={annQuote}
                      onChange={(e) => setAnnQuote(e.target.value)}
                      placeholder="Quote phrase from text..."
                      className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs"
                    />
                    <input
                      value={annComment}
                      onChange={(e) => setAnnComment(e.target.value)}
                      placeholder="Add inline annotation comment..."
                      className="sm:col-span-6 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs"
                    />
                    <button
                      type="submit"
                      className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      Annotate
                    </button>
                  </form>
                </div>
              </div>

              {/* AI Draft Insights + Flag Error AI Missed */}
              {selectedSub.aiDraft && (
                <div className="bg-[var(--bg-surface)] border border-[var(--brand-action)]/25 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-ink)]">
                      Draf Evaluasi AI (Dapat diubah, dosen menentukan skor akhir)
                    </span>
                    <span className="text-xs font-mono text-[var(--brand-text)] tabular-nums">
                      Suggested: {selectedSub.aiDraft.suggestedScore}/{selectedAsg.points}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30/70">
                      <p className="font-semibold text-[var(--semantic-success)]">Strengths</p>
                      <ul className="mt-1 list-disc list-inside text-[var(--text-ink-2)] space-y-0.5">
                        {selectedSub.aiDraft.strengths.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30/70">
                      <p className="font-semibold text-[var(--semantic-warning)]">Suggested Improvements</p>
                      <ul className="mt-1 list-disc list-inside text-[var(--text-ink-2)] space-y-0.5">
                        {selectedSub.aiDraft.improvements.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Flag Error AI Missed */}
                  <form onSubmit={handleFlagMissedError} className="flex gap-2 pt-1">
                    <input
                      value={missedErrorInput}
                      onChange={(e) => setMissedErrorInput(e.target.value)}
                      placeholder="Flag an error the AI missed (saved to assignment insights)..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] whitespace-nowrap"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      Flag Missed Error
                    </button>
                  </form>
                  {selectedSub.aiDraft.missedErrors.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedSub.aiDraft.missedErrors.map((me, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 rounded bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30 text-[11px]"
                        >
                          Missed error: {me}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Rubric + Score + Staged Release Controls */}
              <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--text-ink)]">Rubric & Final Score</h3>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={selectedAsg.points}
                      value={score}
                      onChange={(e) => setScore(Number(e.target.value) || 0)}
                      className="w-20 px-2.5 py-1 rounded-lg border border-[var(--border-strong)] font-mono text-sm font-semibold text-right tabular-nums"
                    />
                    <span className="text-xs font-mono text-[var(--text-ink-3)]">/ {selectedAsg.points} pts</span>
                  </div>
                </div>

                <div className="space-y-3">
                  {selectedAsg.rubric.map((crit) => (
                    <div key={crit.id} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-[var(--text-ink)]">{crit.title}</span>
                        <span className="font-mono text-[var(--text-ink-3)] tabular-nums">
                          {rubricScores[crit.id] ?? 0} / {crit.maxPoints}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {crit.levels.map((lvl) => {
                          const active = rubricScores[crit.id] === lvl.points;
                          return (
                            <button
                              key={lvl.label}
                              type="button"
                              onClick={() => handleSelectRubricLevel(crit.id, lvl.points)}
                              className={`p-2 rounded-lg border text-left text-xs transition-colors ${
                                active
                                  ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--text-ink)]'
                                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                              }`}
                            >
                              <p className="font-semibold">
                                {lvl.label} ({lvl.points})
                              </p>
                              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 line-clamp-2">
                                {lvl.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                    Written Feedback for Student
                  </label>
                  <textarea
                    rows={3}
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="Concise, constructive feedback..."
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                  <p className="text-xs text-[var(--text-ink-3)]">
                    {selectedIsStale
                      ? 'Penerbitan dikunci sampai draf AI diperbarui untuk revisi terbaru mahasiswa.'
                      : 'Mahasiswa tidak dapat melihat nilai draf sebelum Anda menerbitkannya.'}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => void handleSave(false)}
                      className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50 whitespace-nowrap"
                    >
                      Simpan sebagai Draf
                    </button>
                    {selectedSub.status === 'graded' && !selectedSub.released ? (
                      <button
                        type="button"
                        disabled={publishing || selectedIsStale}
                        title={
                          selectedIsStale
                            ? 'Perbarui draf AI terlebih dahulu agar sesuai revisi terbaru mahasiswa.'
                            : 'Terbitkan nilai ke mahasiswa'
                        }
                        onClick={() => void handleReleaseExisting()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        {selectedIsStale ? (
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {publishing ? 'Menerbitkan...' : 'Terbitkan Sekarang'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={publishing || selectedIsStale}
                        title={
                          selectedIsStale
                            ? 'Perbarui draf AI terlebih dahulu agar sesuai revisi terbaru mahasiswa.'
                            : 'Simpan dan terbitkan nilai ke mahasiswa'
                        }
                        onClick={() => void handleSave(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        {selectedIsStale ? (
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {publishing ? 'Menerbitkan...' : 'Simpan & Terbitkan'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
