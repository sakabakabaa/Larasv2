import React, { useState } from 'react';
import {
  AlertCircle,
  BarChart2,
  ClipboardCheck,
  Copy,
  FileScan,
  LayoutGrid,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Assignment, Course, StudentProfile } from '../types/lms';
import {
  formatDueLabel,
  getStatusPillClasses,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import { defaultAssignmentDueDate } from '../shared/assignmentBuilder';
import { api } from '../data/api';
import { PaperExtractModal } from './grading/GradingModals';
import { useT, type TKey } from '../i18n';
import { AnimatedModal } from './motion';
import { ConfirmDialog } from './states';
import { DESKTOP_ONLY_MIN_WIDTH } from './workspace/DesktopOnlyGate';
import { useWorkspaceMinWidth } from './workspace/tokens';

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
    addAssignment,
    deleteAssignment,
    submitAssignment,
    navigate,
    pushToast,
  } = useLMS();
  const t = useT();
  const builderFits = useWorkspaceMinWidth(DESKTOP_ONLY_MIN_WIDTH);
  const [creating, setCreating] = useState(false);
  const [pendingDeleteDraft, setPendingDeleteDraft] = useState<Assignment | null>(null);

  // Defense-in-depth: students never see unpublished drafts
  const courseAssignments = assignments.filter(
    (a) => a.courseId === course.id && (role === 'dosen' || a.published)
  );
  const publishedCount = courseAssignments.filter((a) => a.published).length;
  const draftCount = courseAssignments.length - publishedCount;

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

  const handleCreateInBuilder = async () => {
    if (creating) return;
    if (!builderFits) {
      pushToast(t('courseAsg.createDesktopOnly'), 'info');
      return;
    }
    setCreating(true);
    try {
      const created = await addAssignment(course.id, {
        title: t('courseAsg.untitledDraftTitle', { n: courseAssignments.length + 1 }),
        category: 'Assignments',
        dueDate: defaultAssignmentDueDate(),
        dueTime: '23:59',
        points: 100,
        allowedAttempts: 2,
        published: false,
        brief: '',
        instructions: [],
        criteria: [],
        elements: [],
      });
      if (!created) return;
      navigate({
        view: 'builder',
        courseId: course.id,
        targetType: 'assignment',
        targetId: created.id,
      });
    } finally {
      setCreating(false);
    }
  };

  if (role === 'admin') {
    return null;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('courseAsg.title')}</h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5 tabular-nums">
            {t('courseAsg.published', { count: publishedCount, code: course.code })}
            {role === 'dosen' && draftCount > 0
              ? ` · ${t('courseAsg.draftCountSuffix', { count: draftCount })}`
              : ''}
          </p>
        </div>
        {role === 'dosen' && (
          <button
            type="button"
            disabled={creating}
            onClick={() => void handleCreateInBuilder()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            <Plus className="w-4 h-4" />
            {t('courseAsg.newAssignment')}
          </button>
        )}
      </div>

      {courseAssignments.length === 0 ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-10 text-center">
          <p className="text-sm text-[var(--text-ink-2)]">{t('courseAsg.empty')}</p>
          {role === 'dosen' && (
            <button
              type="button"
              disabled={creating}
              onClick={() => void handleCreateInBuilder()}
              className="mt-3 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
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
            const isDraft = !asg.published;

            return (
              <div
                key={asg.id}
                onClick={() =>
                  isDraft && role === 'dosen'
                    ? navigate({
                        view: 'builder',
                        courseId: course.id,
                        targetType: 'assignment',
                        targetId: asg.id,
                      })
                    : navigate({ view: 'assignment', courseId: course.id, assignmentId: asg.id })
                }
                className="p-4 sm:px-5 hover:bg-[var(--bg-surface-2)]/80 transition-colors cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] text-[11px] font-medium">
                      {CATEGORY_KEY[asg.category] ? t(CATEGORY_KEY[asg.category]) : asg.category}
                    </span>
                    {role === 'dosen' && isDraft && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]" aria-hidden="true" />
                        {t('courseAsg.draftBadge')}
                      </span>
                    )}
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
                      {sub?.status === 'submitted' || sub?.status === 'graded'
                        ? t('courseAsg.view')
                        : t('courseAsg.handIn')}
                    </span>
                  </div>
                ) : isDraft ? (
                  <div
                    className="flex flex-wrap items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap transition-colors"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      {t('courseAsg.continueInBuilder')}
                    </button>
                    {asgSubs.length === 0 && (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteDraft(asg)}
                        title={t('courseAsg.deleteDraft')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] hover:opacity-90 whitespace-nowrap transition-opacity"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {t('courseAsg.deleteDraft')}
                      </button>
                    )}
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

      {/* Delete Draft Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(pendingDeleteDraft)}
        title={t('builder.assignment.discardConfirmTitle')}
        itemName={pendingDeleteDraft?.title ?? ''}
        description={t('builder.assignment.discardConfirmDesc')}
        confirmLabel={t('courseAsg.deleteDraft')}
        onCancel={() => setPendingDeleteDraft(null)}
        onConfirm={() => {
          const target = pendingDeleteDraft;
          setPendingDeleteDraft(null);
          if (target) void deleteAssignment(target.id);
        }}
      />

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
