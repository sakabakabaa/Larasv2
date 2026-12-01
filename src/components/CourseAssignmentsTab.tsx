import React, { useState } from 'react';
import {
  AlertCircle,
  BarChart2,
  ClipboardCheck,
  Copy,
  FileScan,
  LayoutGrid,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Assignment, AssignmentCategory, Course, StudentProfile } from '../types/lms';
import {
  formatDueLabel,
  getStatusPillClasses,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import { api, generateRequestId, unwrapResult } from '../data/api';
import { PaperExtractModal } from './grading/GradingModals';
import { useT, type TKey } from '../i18n';
import { AnimatedModal } from './motion';
import { DateField, Select } from './ui/controls';

const CATEGORY_KEY: Record<string, TKey> = {
  Assignments: 'courseAsg.category.assignments',
  Quizzes: 'courseAsg.category.quizzes',
  Labs: 'courseAsg.category.labs',
  Essays: 'courseAsg.category.essays',
  Midterm: 'courseAsg.category.midterm',
  Final: 'courseAsg.category.final',
};

export const CourseAssignmentsTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    assignments,
    submissions,
    students,
    getStudentSubmission,
    getNeedsGradingQueue,
    getCourseAIContext,
    addAssignment,
    submitAssignment,
    navigate,
    pushToast,
  } = useLMS();
  const t = useT();

  const courseAssignments = assignments.filter((a) => a.courseId === course.id);

  // Create Assignment modal + AI draft
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<AssignmentCategory>('Assignments');
  const [dueDate, setDueDate] = useState(() => api.schedule.getTodayIso());
  const [dueTime, setDueTime] = useState('11:59 PM');
  const [points, setPoints] = useState(100);
  const [allowedAttempts, setAllowedAttempts] = useState(2);
  const [brief, setBrief] = useState('');
  const [instructionsText, setInstructionsText] = useState('');
  const [criteria, setCriteria] = useState<
    { title: string; maxPoints: number; exemplary?: string; proficient?: string; developing?: string }[]
  >([
    { title: 'Conceptual Rigor', maxPoints: 50 },
    { title: 'Analysis & Clarity', maxPoints: 50 },
  ]);
  const [aiTopicPrompt, setAiTopicPrompt] = useState('');
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiDraftSources, setAiDraftSources] = useState<{ fileId: string; fileName: string }[]>([]);

  // Bulk Paper Submission modal (real server extraction & enrolled student match)
  const [paperAsg, setPaperAsg] = useState<Assignment | null>(null);
  const [paperEnrolledStudents, setPaperEnrolledStudents] = useState<StudentProfile[]>(students);

  // Insights drawer
  const [insightsAsg, setInsightsAsg] = useState<Assignment | null>(null);

  const openPaperModal = (asg: Assignment) => {
    setPaperAsg(asg);
    setPaperEnrolledStudents(students);
    void api.assignments.getParticipants(asg.id).then((res) => {
      if (res.ok) {
        setPaperEnrolledStudents(res.data.participants.map((p) => p.student));
      }
    });
  };

  const handleAiDraftAssignment = async () => {
    const topic = aiTopicPrompt.trim() || title.trim() || `${course.title} applied assignment`;
    setAiDrafting(true);
    setAiDraftSources([]);
    try {
      const data = unwrapResult(
        await api.ai.lecturerAssistant(
          {
            toolAction: 'draft_assignment',
            message: `Draft a university assignment for topic: ${topic}. Total points: ${points}.`,
            courseId: course.id,
          },
          generateRequestId()
        )
      );
      const parsed = JSON.parse(data.output) as {
        title?: string;
        brief?: string;
        instructions?: string[];
        rubric?: { title: string; maxPoints: number; exemplary: string; proficient: string; developing: string }[];
      };
      if (parsed.title) setTitle(parsed.title);
      if (parsed.brief) setBrief(parsed.brief);
      if (Array.isArray(parsed.instructions)) setInstructionsText(parsed.instructions.join('\n'));
      if (Array.isArray(parsed.rubric) && parsed.rubric.length > 0) {
        setCriteria(parsed.rubric);
        setPoints(parsed.rubric.reduce((acc, r) => acc + (r.maxPoints || 0), 0) || points);
      }
      setAiDraftSources(data.sources ?? []);
      pushToast(t('courseAsg.toastAiPopulated'), 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('courseAsg.toastAiFailed'), 'error');
    } finally {
      setAiDrafting(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const created = await addAssignment(course.id, {
      title,
      category,
      dueDate,
      dueTime,
      points,
      allowedAttempts,
      brief: brief || 'Complete the task according to the rubric below.',
      instructions: instructionsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      criteria,
    });
    if (!created) return;
    setCreateOpen(false);
    setTitle('');
    setBrief('');
    setInstructionsText('');
    setAiTopicPrompt('');
  };

  // Paper extraction & submission handled cleanly by PaperExtractModal

  if (role === 'admin') {
    return null;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('courseAsg.title')}</h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5 tabular-nums">
            {t('courseAsg.published', { count: courseAssignments.length, code: course.code })}
          </p>
        </div>
        {role === 'dosen' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const created = await addAssignment(course.id, {
                  title: `Interactive Assignment ${courseAssignments.length + 1}`,
                  category: 'Assignments',
                  dueDate: api.schedule.getTodayIso(),
                  dueTime: '11:59 PM',
                  points: 40,
                  allowedAttempts: 2,
                  brief: 'Complete the interactive activity blocks below.',
                  instructions: ['Complete every prompt and check your work before submitting.'],
                  criteria: [
                    { title: 'Conceptual Rigor', maxPoints: 20 },
                    { title: 'Analysis & Clarity', maxPoints: 20 },
                  ],
                });
                if (!created) return;
                navigate({
                  view: 'builder',
                  courseId: course.id,
                  targetType: 'assignment',
                  targetId: created.id,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 text-[var(--text-ink-2)] hover:text-[var(--brand-text)] transition-colors whitespace-nowrap"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[var(--brand-text)]" />
              {t('courseAsg.visualBuilder')}
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {t('courseAsg.newAssignment')}
            </button>
          </div>
        )}
      </div>

      {courseAssignments.length === 0 ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-10 text-center">
          <p className="text-sm text-[var(--text-ink-2)]">{t('courseAsg.empty')}</p>
          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mt-3 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white"
            >
              {t('courseAsg.newAssignmentPlus')}
            </button>
          )}
        </div>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
          {courseAssignments.map((asg) => {
            const sub = getStudentSubmission(asg.id);
            const status = getStudentAssignmentStatus(asg, sub);
            const asgSubs = submissions.filter((s) => s.assignmentId === asg.id);
            const submittedCount = asgSubs.filter(
              (s) => s.status === 'submitted' || s.status === 'graded'
            ).length;
            const queueCount = getNeedsGradingQueue(course.id, asg.id).length;

            return (
              <div
                key={asg.id}
                onClick={() =>
                  navigate({ view: 'assignment', courseId: course.id, assignmentId: asg.id })
                }
                className="p-4 sm:px-5 hover:bg-[var(--bg-surface-2)]/80 transition-colors cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] text-[11px] font-medium">
                      {t(CATEGORY_KEY[asg.category])}
                    </span>
                    <h3 className="text-sm font-semibold text-[var(--text-ink)] truncate">{asg.title}</h3>
                  </div>
                  <p className="text-xs text-[var(--text-ink-3)] tabular-nums">
                    {t('courseAsg.dueLine', {
                      due: formatDueLabel(asg.dueDate, asg.dueTime),
                      points: asg.points,
                      attempts: t('courseAsg.attemptsAllowed', { count: asg.allowedAttempts }),
                    })}
                  </p>
                </div>

                {role === 'mahasiswa' ? (
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${getStatusPillClasses(
                        status.tone
                      )}`}
                    >
                      {status.label}
                    </span>
                    <span className="text-xs font-medium text-[var(--brand-text)] whitespace-nowrap">
                      {sub?.status === 'submitted' || sub?.status === 'graded' ? t('courseAsg.view') : t('courseAsg.handIn')}
                    </span>
                  </div>
                ) : (
                  <div
                    className="flex flex-wrap items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-xs font-mono text-[var(--text-ink-2)] tabular-nums mr-1">
                      {t('courseAsg.handedIn', { submitted: submittedCount, total: students.length })}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        navigate({
                          view: 'builder',
                          courseId: course.id,
                          targetType: 'assignment',
                          targetId: asg.id,
                        })
                      }
                      title={t('courseAsg.openBuilder')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint)] whitespace-nowrap transition-colors"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      {t('courseAsg.builder')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/?tugas=${asg.publicToken}`;
                        navigator.clipboard?.writeText(url);
                        pushToast(t('courseAsg.copied', { token: asg.publicToken }), 'success');
                      }}
                      title={t('courseAsg.copyLink')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {t('courseAsg.link')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openPaperModal(asg)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                    >
                      <FileScan className="w-3.5 h-3.5" />
                      {t('courseAsg.paperScan')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setInsightsAsg(asg)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                    >
                      <BarChart2 className="w-3.5 h-3.5" />
                      {t('courseAsg.insights')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId: course.id, assignmentId: asg.id })
                      }
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
                        queueCount > 0
                          ? 'bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]'
                          : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] hover:bg-[var(--border-strong)]'
                      }`}
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      {queueCount > 0 ? t('courseAsg.grade', { count: queueCount }) : t('courseAsg.review')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Assignment + AI Draft Modal */}
      <AnimatedModal
        open={createOpen && role === 'dosen'}
        onBackdropClick={() => setCreateOpen(false)}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
      >
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-ink)]">{t('courseAsg.newModalTitle')}</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 overflow-y-auto space-y-4">
              {/* AI Draft Assistant Strip */}
              <div className="p-3.5 rounded-xl bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25/80 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink)]">
                  <Sparkles className="w-3.5 h-3.5" />
                  {t('courseAsg.aiStrip')}
                </div>
                <div className="flex gap-2">
                  <input
                    value={aiTopicPrompt}
                    onChange={(e) => setAiTopicPrompt(e.target.value)}
                    placeholder={t('courseAsg.aiTopicPlaceholder')}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--brand-action)]/25 bg-[var(--bg-surface)] text-xs"
                  />
                  <button
                    type="button"
                    disabled={aiDrafting}
                    onClick={handleAiDraftAssignment}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
                  >
                    {aiDrafting ? t('courseAsg.drafting') : t('courseAsg.aiDraft')}
                  </button>
                </div>
                {aiDraftSources.length > 0 && (
                  <p className="text-[11px] text-[var(--text-ink-3)]">
                    {t('courseAsg.sources', { files: aiDraftSources.map((s) => s.fileName).join(', ') })}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseAsg.fieldTitle')}</label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Übung 3: Nebensätze mit weil & dass"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseAsg.fieldCategory')}</label>
                  <Select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as AssignmentCategory)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                  >
                    <option value="Assignments">{t('courseAsg.category.assignments')}</option>
                    <option value="Quizzes">{t('courseAsg.category.quizzes')}</option>
                    <option value="Labs">{t('courseAsg.category.labs')}</option>
                    <option value="Essays">{t('courseAsg.category.essays')}</option>
                    <option value="Midterm">{t('courseAsg.category.midterm')}</option>
                    <option value="Final">{t('courseAsg.category.final')}</option>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseAsg.fieldDueDate')}</label>
                  <DateField
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseAsg.fieldDueTime')}</label>
                  <input
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseAsg.fieldPoints')}</label>
                  <input
                    type="number"
                    min={1}
                    value={points}
                    onChange={(e) => setPoints(Number(e.target.value) || 100)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseAsg.fieldAttempts')}</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={allowedAttempts}
                    onChange={(e) => setAllowedAttempts(Number(e.target.value) || 1)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">{t('courseAsg.fieldBrief')}</label>
                <textarea
                  rows={2}
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  placeholder={t('courseAsg.briefPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('courseAsg.fieldInstructions')}
                </label>
                <textarea
                  rows={3}
                  value={instructionsText}
                  onChange={(e) => setInstructionsText(e.target.value)}
                  placeholder={t('courseAsg.instructionsPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-[var(--text-ink-2)]">{t('courseAsg.rubric')}</label>
                  <button
                    type="button"
                    onClick={() => setCriteria((prev) => [...prev, { title: 'New Criterion', maxPoints: 20 }])}
                    className="text-xs font-medium text-[var(--brand-text)] hover:underline"
                  >
                    {t('courseAsg.addCriterion')}
                  </button>
                </div>
                {criteria.map((c, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={c.title}
                      onChange={(e) =>
                        setCriteria((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                        )
                      }
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      value={c.maxPoints}
                      onChange={(e) =>
                        setCriteria((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, maxPoints: Number(e.target.value) || 0 } : item
                          )
                        )
                      }
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setCriteria((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                >
                  {t('courseAsg.publish')}
                </button>
              </div>
            </form>
      </AnimatedModal>

      {/* Real Paper Extraction & Enrolled Student Match Modal */}
      {role === 'dosen' && (
        <PaperExtractModal
          open={Boolean(paperAsg)}
          assignment={paperAsg}
          enrolledStudents={paperEnrolledStudents}
          onSubmitPaper={async (payload) => {
            await submitAssignment(payload.assignmentId, {
              mode: 'paper_scan',
              textResponse: payload.textResponse,
              attachmentName: payload.attachmentName,
              attachmentContentBase64: payload.attachmentContentBase64,
              attachmentMimeType: payload.attachmentMimeType,
              onBehalfOfStudentId: payload.studentId,
            });
          }}
          onClose={() => setPaperAsg(null)}
        />
      )}

      {/* Assignment Insights Modal */}
      <AnimatedModal
        open={Boolean(insightsAsg && role === 'dosen')}
        onBackdropClick={() => setInsightsAsg(null)}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4"
      >
        {insightsAsg && (() => {
          const asgSubs = submissions.filter((s) => s.assignmentId === insightsAsg.id);
          const submitted = asgSubs.filter((s) => s.status === 'submitted' || s.status === 'graded');
          const late = asgSubs.filter((s) => s.isLate);
          const missing = students.length - submitted.length;
          const rate = students.length ? Math.round((submitted.length / students.length) * 100) : 0;

          return (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-mono text-[var(--brand-text)]">{t('courseAsg.insightsTitle')}</p>
                  <h3 className="text-base font-semibold text-[var(--text-ink)] mt-0.5">{insightsAsg.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setInsightsAsg(null)}
                  className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">{rate}%</p>
                  <p className="text-[11px] text-[var(--text-ink-3)]">{t('courseAsg.submitted')}</p>
                </div>
                <div className="p-3 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30/80">
                  <p className="text-lg font-mono font-semibold text-[var(--semantic-warning)] tabular-nums">{late.length}</p>
                  <p className="text-[11px] text-[var(--semantic-warning)]">{t('courseAsg.late')}</p>
                </div>
                <div className="p-3 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30/80">
                  <p className="text-lg font-mono font-semibold text-[var(--semantic-danger)] tabular-nums">{Math.max(0, missing)}</p>
                  <p className="text-[11px] text-[var(--semantic-danger)]">{t('courseAsg.missing')}</p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--text-ink-2)] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-[var(--semantic-warning)]" />
                  {t('courseAsg.commonErrors')}
                </p>
                {(insightsAsg.commonErrors ?? []).length === 0 ? (
                  <p className="text-xs text-[var(--text-ink-3)]">{t('courseAsg.noErrors')}</p>
                ) : (
                  <ul className="space-y-1.5">
                    {(insightsAsg.commonErrors ?? []).map((err, i) => (
                      <li key={i} className="text-xs text-[var(--text-ink-2)] p-2.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                        {err}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setInsightsAsg(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white"
                >
                  {t('common.close')}
                </button>
              </div>
            </>
          );
        })()}
      </AnimatedModal>
    </div>
  );
};
