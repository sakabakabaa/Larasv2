import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  MessageSquarePlus,
  Send,
  Sparkles,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { apiRequest } from '../utils/apiClient';
import { isAiDraftStale } from '../utils/formatters';

interface GradingQueueViewProps {
  initialCourseId?: string;
  initialAssignmentId?: string;
  initialSubmissionId?: string;
}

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
  }, [selectedSub?.id]);

  const unreleasedCount = useMemo(
    () =>
      submissions.filter(
        (s) =>
          s.status === 'graded' &&
          !s.released &&
          (courseFilter === 'all' || s.courseId === courseFilter)
      ).length,
    [submissions, courseFilter]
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
      const data = await apiRequest<{ output: string }>('/api/ai/draft-evaluation', {
        method: 'POST',
        body: {
          assignmentTitle: selectedAsg.title,
          maxPoints: selectedAsg.points,
          rubricSummary,
          studentName: selectedStudent?.name,
          submissionText:
            selectedSub.textResponse ||
            `Attachment submitted: ${selectedSub.attachmentName || 'file'}`,
        },
      });
      const parsed = JSON.parse(data.output) as {
        suggestedScore: number;
        summaryFeedback: string;
        strengths: string[];
        improvements: string[];
        annotations: { quote: string; comment: string }[];
      };
      setSubmissionAIDraft(selectedSub.id, {
        generatedAt: 'Just now',
        generatedForRevision: selectedSub.revisions.length || 1,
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
      pushToast(err instanceof Error ? err.message : 'AI draft evaluation failed.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleSave = (releaseNow: boolean) => {
    if (!selectedSub) return;
    gradeSubmission(selectedSub.id, score, rubricScores, feedback, releaseNow);
    const nextItem = queue.find((q) => q.id !== selectedSub.id);
    if (releaseNow && nextItem) {
      setSelectedId(nextItem.id);
    }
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
          <h1 className="text-xl sm:text-2xl font-semibold text-gray-900 tracking-tight">
            Grading Queue (Penilaian)
          </h1>
          <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
            {queue.length} item(s) in queue · {unreleasedCount} graded draft(s) ready for release
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-700"
          >
            <option value="all">All courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setGroupBy('assignment')}
              className={`px-2.5 py-1 rounded-md font-medium ${
                groupBy === 'assignment' ? 'bg-gray-900 text-white' : 'text-gray-600'
              }`}
            >
              By Assignment
            </button>
            <button
              type="button"
              onClick={() => setGroupBy('course')}
              className={`px-2.5 py-1 rounded-md font-medium ${
                groupBy === 'course' ? 'bg-gray-900 text-white' : 'text-gray-600'
              }`}
            >
              By Course
            </button>
          </div>

          {unreleasedCount > 0 && (
            <button
              type="button"
              onClick={() =>
                releaseBatchForCourseOrAssignment(
                  courseFilter === 'all' ? undefined : courseFilter
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              Batch Publish ({unreleasedCount})
            </button>
          )}
        </div>
      </header>

      {queue.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-12 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
          <p className="text-base font-semibold text-gray-900 mt-3">Grading queue is clear</p>
          <p className="text-xs text-gray-500 mt-1">
            All submitted work has been graded and released.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Queue Rail */}
          <aside className="lg:col-span-4 bg-white border border-gray-200 rounded-xl overflow-hidden">
            <div className="divide-y divide-gray-100 max-h-[75vh] overflow-y-auto">
              {groupedQueue.map(([groupName, items]) => (
                <div key={groupName}>
                  <div className="px-4 py-2 bg-gray-50 border-b border-gray-100 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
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
                        className={`w-full text-left px-4 py-3 border-b border-gray-100 last:border-b-0 transition-colors ${
                          isSelected ? 'bg-indigo-50/70' : 'hover:bg-gray-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium text-gray-900 truncate">
                            {stu?.name}
                          </p>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${
                              sub.status === 'graded'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {sub.status === 'graded' ? 'Draft Grade' : 'Submitted'}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 truncate mt-0.5">
                          {asg?.title} · NIM {stu?.nim}
                        </p>
                        {stale && (
                          <p className="text-[11px] text-amber-700 font-medium mt-1 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            Stale AI draft (student revised work)
                          </p>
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
              {isAiDraftStale(selectedSub) && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Stale AI Draft Detected</p>
                      <p className="mt-0.5">
                        This AI draft was generated for revision #{selectedSub.aiDraft?.generatedForRevision}, but the student uploaded revision #{selectedSub.revisions.length}. Regenerate before approving.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={handleGenerateAiDraft}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-700 text-white hover:bg-amber-800 whitespace-nowrap shrink-0"
                  >
                    Re-Run AI Draft
                  </button>
                </div>
              )}

              {/* Student Submission Viewer + Annotations */}
              <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100">
                  <div>
                    <p className="text-xs font-mono text-gray-500">
                      {selectedCourse?.code} · {selectedAsg.title} · Revision #{selectedSub.revisions.length || 1}
                    </p>
                    <h2 className="text-base font-semibold text-gray-900 mt-0.5">
                      {selectedStudent.name} (NIM {selectedStudent.nim})
                    </h2>
                  </div>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={handleGenerateAiDraft}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-800 border border-indigo-200/80 hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiBusy ? 'Drafting Evaluation...' : 'AI Draft Evaluation'}
                  </button>
                </div>

                <div className="p-4 rounded-lg bg-gray-50 border border-gray-200 text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">
                  {selectedSub.textResponse || `Submitted attachment: ${selectedSub.attachmentName}`}
                </div>

                {/* Inline Text Annotations */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-gray-800">
                    Text Annotations ({selectedSub.annotations.length})
                  </p>
                  {selectedSub.annotations.map((ann) => (
                    <div key={ann.id} className="p-2.5 rounded-lg bg-indigo-50/50 border border-indigo-100 text-xs">
                      <span className="font-mono text-indigo-800">&ldquo;{ann.quote}&rdquo;</span>
                      <p className="text-gray-700 mt-0.5">{ann.comment}</p>
                    </div>
                  ))}
                  <form onSubmit={handleAddAnnotation} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      value={annQuote}
                      onChange={(e) => setAnnQuote(e.target.value)}
                      placeholder="Quote phrase from text..."
                      className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs"
                    />
                    <input
                      value={annComment}
                      onChange={(e) => setAnnComment(e.target.value)}
                      placeholder="Add inline annotation comment..."
                      className="sm:col-span-6 px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs"
                    />
                    <button
                      type="submit"
                      className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      Annotate
                    </button>
                  </form>
                </div>
              </div>

              {/* AI Draft Insights + Flag Error AI Missed */}
              {selectedSub.aiDraft && (
                <div className="bg-white border border-indigo-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-900">
                      AI Draft Evaluation (Editable — lecturer decides final score)
                    </span>
                    <span className="text-xs font-mono text-indigo-700 tabular-nums">
                      Suggested: {selectedSub.aiDraft.suggestedScore}/{selectedAsg.points}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200/70">
                      <p className="font-semibold text-emerald-900">Strengths</p>
                      <ul className="mt-1 list-disc list-inside text-gray-700 space-y-0.5">
                        {selectedSub.aiDraft.strengths.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="p-3 rounded-lg bg-amber-50/60 border border-amber-200/70">
                      <p className="font-semibold text-amber-900">Suggested Improvements</p>
                      <ul className="mt-1 list-disc list-inside text-gray-700 space-y-0.5">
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
                      className="flex-1 px-3 py-1.5 rounded-lg border border-gray-300 text-xs"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 whitespace-nowrap"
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
                          className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-[11px]"
                        >
                          Missed error: {me}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Rubric + Score + Staged Release Controls */}
              <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900">Rubric & Final Score</h3>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={selectedAsg.points}
                      value={score}
                      onChange={(e) => setScore(Number(e.target.value) || 0)}
                      className="w-20 px-2.5 py-1 rounded-lg border border-gray-300 font-mono text-sm font-semibold text-right tabular-nums"
                    />
                    <span className="text-xs font-mono text-gray-500">/ {selectedAsg.points} pts</span>
                  </div>
                </div>

                <div className="space-y-3">
                  {selectedAsg.rubric.map((crit) => (
                    <div key={crit.id} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-gray-900">{crit.title}</span>
                        <span className="font-mono text-gray-500 tabular-nums">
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
                                  ? 'border-indigo-700 bg-indigo-50/70 text-indigo-950'
                                  : 'border-gray-200 hover:bg-gray-50 text-gray-700'
                              }`}
                            >
                              <p className="font-semibold">
                                {lvl.label} ({lvl.points})
                              </p>
                              <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-2">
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
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Written Feedback for Student
                  </label>
                  <textarea
                    rows={3}
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="Concise, constructive feedback..."
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                  <p className="text-xs text-gray-500">
                    Students cannot see draft grades until you publish them.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSave(false)}
                      className="px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                    >
                      Save as Draft (Hold)
                    </button>
                    {selectedSub.status === 'graded' && !selectedSub.released ? (
                      <button
                        type="button"
                        onClick={() => releaseSubmission(selectedSub.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Release Now
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSave(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Save & Publish Now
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
