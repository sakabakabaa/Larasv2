import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart2,
  Check,
  ChevronDown,
  Copy,
  FileScan,
  LayoutGrid,
  PencilLine,
  RotateCcw,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Assignment, Course, StudentProfile } from '../types/lms';
import { countTaskStudents } from '../shared/taskClass';
import {
  groupLecturerTasks,
  groupStudentTasks,
  type LecturerTaskRow,
  type StudentTaskRow,
} from '../shared/courseTasks';
import { isValidIsoDate } from '../shared/calendarLayout';
import { formatJakartaTime24 } from '../shared/liveClassHelpers';
import { api } from '../data/api';
import { PaperExtractModal } from './grading/GradingModals';
import { formatNumber, useI18n, type TKey } from '../i18n';
import { AnimatedAccordion, AnimatedModal } from './motion';
import { AssignmentActionsMenu } from './assignments/AssignmentActionsMenu';
import { DateTile } from './course/DateTile';
import { TASK_BUTTON_PRIMARY, TASK_BUTTON_QUIET, TaskRow, TaskTile } from './course/TaskRow';
import { useCreateTaskDraft } from './course/useCreateTaskDraft';

const CATEGORY_KEY: Record<string, TKey> = {
  Assignments: 'courseAsg.category.assignments',
  Quizzes: 'courseAsg.category.quizzes',
  Labs: 'courseAsg.category.labs',
  Essays: 'courseAsg.category.essays',
  Midterm: 'courseAsg.category.midterm',
  Final: 'courseAsg.category.final',
};

const LIST = 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden';

const TaskGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h2 className="mb-2 text-[13px] font-semibold text-[var(--text-ink-2)]">{title}</h2>
    <ul className={LIST}>{children}</ul>
  </section>
);

export const CourseAssignmentsTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    assignments,
    submissions,
    courseSectionsByCourse,
    studentSectionsByCourse,
    currentStudent,
    submitAssignment,
    navigate,
    pushToast,
  } = useLMS();
  const { t, locale } = useI18n();
  const { createTaskDraft, creating } = useCreateTaskDraft(course);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const [finishedOpen, setFinishedOpen] = useState(false);

  const courseTasks = useMemo(() => assignments.filter((a) => a.courseId === course.id), [assignments, course.id]);
  const lecturerTasks = useMemo(
    () => groupLecturerTasks({ tasks: courseTasks, submissions, now }),
    [courseTasks, submissions, now]
  );
  // Students never see unpublished drafts, groupStudentTasks leaves them out
  const studentTasks = useMemo(
    () => groupStudentTasks({ tasks: courseTasks, submissions, studentId: currentStudent.id, now }),
    [courseTasks, submissions, currentStudent.id, now]
  );

  const classes = courseSectionsByCourse[course.id] ?? [];
  const studentCountOf = (asg: Assignment) =>
    countTaskStudents(asg, course.enrolledCount, studentSectionsByCourse[course.id]);
  const classLabelOf = (asg: Assignment) => {
    if (classes.length === 0) return null;
    const own = classes.find((s) => s.id === asg.sectionId);
    return own ? t('sections.label', { name: own.name }) : t('courseAsg.classAll');
  };

  // Bulk Paper Submission modal (real server extraction & enrolled student match)
  const [paperAsg, setPaperAsg] = useState<Assignment | null>(null);
  const [paperEnrolledStudents, setPaperEnrolledStudents] = useState<StudentProfile[]>([]);

  // Insights drawer
  const [insightsAsg, setInsightsAsg] = useState<Assignment | null>(null);

  const openPaperModal = (asg: Assignment) => {
    setPaperAsg(asg);
    setPaperEnrolledStudents([]);
    void api.assignments.getParticipants(asg.id).then((res) => {
      if (res.ok) {
        setPaperEnrolledStudents(res.data.participants.map((p) => p.student));
      }
    });
  };

  if (role === 'admin') {
    return null;
  }

  const openTask = (asg: Assignment) =>
    navigate({ view: 'assignment', courseId: course.id, assignmentId: asg.id });
  const openBuilder = (asg: Assignment) =>
    navigate({ view: 'builder', courseId: course.id, targetType: 'assignment', targetId: asg.id });
  const openGrading = (asg: Assignment) =>
    navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId: course.id, assignmentId: asg.id });
  const copyLink = (asg: Assignment) => {
    void navigator.clipboard?.writeText(`${window.location.origin}/?tugas=${asg.publicToken}`);
    pushToast(t('courseAsg.copied', { token: asg.publicToken }), 'success');
  };

  const timeLabel = (dueTime: string) =>
    dueTime ? (
      <b className="text-[13px] font-bold text-[var(--text-ink)]">{formatJakartaTime24(dueTime)}</b>
    ) : null;
  const categoryLabel = (asg: Assignment) =>
    CATEGORY_KEY[asg.category] ? t(CATEGORY_KEY[asg.category]) : asg.category;
  const dateLead = (dueDate: string, late = false) =>
    isValidIsoDate(dueDate) ? (
      <DateTile dateIso={dueDate} tone={late ? 'accent' : 'neutral'} />
    ) : (
      <TaskTile tone="neutral">–</TaskTile>
    );

  const renderLecturerRow = ({ task, handedIn, toGrade, unshared }: LecturerTaskRow) => {
    const submissionCount = submissions.filter((s) => s.assignmentId === task.id).length;
    if (!task.published) {
      return (
        <TaskRow
          key={task.id}
          lead={
            <TaskTile tone="draft">
              <PencilLine className="w-[18px] h-[18px]" aria-hidden="true" />
            </TaskTile>
          }
          title={task.title}
          meta={[t('courseTasks.draftHint')]}
          onOpen={() => openBuilder(task)}
          action={
            <button type="button" onClick={() => openBuilder(task)} className={TASK_BUTTON_QUIET}>
              {t('courseTasks.continueEdit')}
            </button>
          }
          menu={<AssignmentActionsMenu assignment={task} submissionCount={submissionCount} variant="row" />}
        />
      );
    }
    const total = studentCountOf(task);
    return (
      <TaskRow
        key={task.id}
        lead={dateLead(task.dueDate)}
        title={task.title}
        meta={[timeLabel(task.dueTime), categoryLabel(task), classLabelOf(task)]}
        progress={
          <p className="mt-1 flex items-center gap-2 text-xs tabular-nums text-[var(--text-ink-3)]">
            <span
              className="hidden sm:block h-[5px] w-20 shrink-0 overflow-hidden rounded-full bg-[var(--bg-surface-3)]"
              aria-hidden="true"
            >
              <span
                className="block h-full rounded-full bg-[var(--text-ink-2)]"
                style={{ width: `${total > 0 ? Math.min(100, (handedIn / total) * 100) : 0}%` }}
              />
            </span>
            <span>
              {t('courseTasks.handedIn', { submitted: handedIn, total })}
              {unshared > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="whitespace-nowrap font-semibold text-[var(--semantic-warning)]">
                    {t('courseTasks.unshared', { count: unshared })}
                  </span>
                </>
              )}
            </span>
          </p>
        }
        onOpen={() => openTask(task)}
        action={
          toGrade > 0 ? (
            <button type="button" onClick={() => openGrading(task)} className={TASK_BUTTON_PRIMARY}>
              {t('courseTasks.grade', { count: toGrade })}
            </button>
          ) : unshared > 0 ? (
            <button type="button" onClick={() => openGrading(task)} className={TASK_BUTTON_QUIET}>
              {t('courseWs.todoReview')}
            </button>
          ) : undefined
        }
        menu={
          <AssignmentActionsMenu
            assignment={task}
            submissionCount={submissionCount}
            variant="row"
            extraItems={[
              { icon: LayoutGrid, label: t('courseTasks.edit'), onSelect: () => openBuilder(task) },
              { icon: Copy, label: t('courseTasks.copyLink'), onSelect: () => copyLink(task) },
              { icon: FileScan, label: t('courseAsg.paperScan'), onSelect: () => openPaperModal(task) },
              { icon: BarChart2, label: t('courseAsg.insights'), onSelect: () => setInsightsAsg(task) },
            ]}
          />
        }
      />
    );
  };

  const renderTodoRow = (row: StudentTaskRow) => {
    const { task, daysLeft, isLate, isRevision } = row;
    // A revision without its own due date keeps the old, passed date: showing it would mislead
    const showDue = !isRevision || isLate || (daysLeft !== null && daysLeft >= 0);
    const when = isLate ? (
      <span className="font-semibold text-[var(--brand-text)]">
        {daysLeft !== null && daysLeft < 0
          ? t('courseTasks.lateDays', { count: -daysLeft })
          : t('courseWs.stripOverdue')}
      </span>
    ) : daysLeft === 0 || daysLeft === 1 ? (
      <span className="font-semibold text-[var(--semantic-warning)]">
        {t(daysLeft === 0 ? 'weeklyOv.day.today' : 'weeklyOv.day.tomorrow')}
      </span>
    ) : daysLeft !== null ? (
      t('courseTasks.daysLeft', { count: daysLeft })
    ) : null;
    return (
      <TaskRow
        key={task.id}
        lead={
          showDue ? (
            dateLead(row.dueDate, isLate)
          ) : (
            <TaskTile tone="neutral">
              <RotateCcw className="w-[18px] h-[18px]" aria-hidden="true" />
            </TaskTile>
          )
        }
        title={task.title}
        meta={[
          isRevision && (
            <span className="font-semibold text-[var(--semantic-warning)]">{t('courseTasks.revision')}</span>
          ),
          showDue && !isLate && timeLabel(row.dueTime),
          showDue && when,
          !isLate && t('courseTasks.points', { points: task.points }),
        ]}
        onOpen={() => openTask(task)}
        action={
          isLate ? (
            <button type="button" onClick={() => openTask(task)} className={TASK_BUTTON_PRIMARY}>
              {t('courseTasks.handIn')}
            </button>
          ) : undefined
        }
      />
    );
  };

  const renderDoneRow = ({ task, score, hasComment }: StudentTaskRow) => (
    <TaskRow
      key={task.id}
      lead={
        score !== null ? (
          <TaskTile tone="success">
            <span className="text-lg font-bold leading-5 tabular-nums">
              {formatNumber(score, locale, { maximumFractionDigits: 1 })}
            </span>
            <span className="text-[11px] font-semibold leading-tight tabular-nums">/ {task.points}</span>
          </TaskTile>
        ) : (
          <TaskTile tone="success">
            <Check className="w-5 h-5" aria-hidden="true" />
          </TaskTile>
        )
      }
      title={task.title}
      meta={[
        score === null
          ? t('courseTasks.waiting')
          : t(hasComment ? 'courseTasks.hasComment' : 'courseTasks.graded'),
      ]}
      onOpen={() => openTask(task)}
    />
  );

  const isDosen = role === 'dosen';
  const isEmpty = isDosen
    ? courseTasks.length === 0
    : studentTasks.todo.length + studentTasks.done.length === 0;
  const { pastUnfinished, open, drafts, finished } = lecturerTasks;

  return (
    <div className="space-y-5">
      {isEmpty ? (
        <div className={`${LIST} p-10 text-center`}>
          <p className="text-sm text-[var(--text-ink-2)]">{t('courseAsg.empty')}</p>
          {isDosen && (
            <button
              type="button"
              disabled={creating}
              onClick={() => void createTaskDraft()}
              className={`${TASK_BUTTON_PRIMARY} mt-3 disabled:opacity-50`}
            >
              {t('courseAsg.newAssignmentPlus')}
            </button>
          )}
        </div>
      ) : isDosen ? (
        <>
          {pastUnfinished.length > 0 && (
            <TaskGroup title={t('courseTasks.pastUnfinished')}>{pastUnfinished.map(renderLecturerRow)}</TaskGroup>
          )}
          {open.length > 0 && <TaskGroup title={t('courseTasks.open')}>{open.map(renderLecturerRow)}</TaskGroup>}
          {drafts.length > 0 && (
            <TaskGroup title={t('courseTasks.drafts')}>{drafts.map(renderLecturerRow)}</TaskGroup>
          )}
          {finished.length > 0 && (
            <div className={LIST}>
              <button
                type="button"
                aria-expanded={finishedOpen}
                onClick={() => setFinishedOpen((v) => !v)}
                className="flex w-full items-center gap-3 px-4 py-3 min-h-12 text-left text-sm font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
              >
                <span className="min-w-0 flex-1 tabular-nums">
                  {t('courseTasks.finished', { count: finished.length })}
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-[var(--text-ink-3)] transition-transform duration-200 ${
                    finishedOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              <AnimatedAccordion open={finishedOpen}>
                <ul className="border-t border-[var(--border-subtle)]">{finished.map(renderLecturerRow)}</ul>
              </AnimatedAccordion>
            </div>
          )}
        </>
      ) : (
        <>
          {studentTasks.todo.length > 0 && (
            <TaskGroup title={t('courseTasks.todo')}>{studentTasks.todo.map(renderTodoRow)}</TaskGroup>
          )}
          {studentTasks.done.length > 0 && (
            <TaskGroup title={t('courseTasks.done')}>{studentTasks.done.map(renderDoneRow)}</TaskGroup>
          )}
        </>
      )}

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
          const total = studentCountOf(insightsAsg);
          const missing = total - submitted.length;
          const rate = total ? Math.min(100, Math.round((submitted.length / total) * 100)) : 0;

          return (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs tabular-nums text-[var(--brand-text)]">{t('courseAsg.insightsTitle')}</p>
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
                  <p className="text-lg font-semibold text-[var(--text-ink)] tabular-nums">{rate}%</p>
                  <p className="text-[11px] text-[var(--text-ink-3)]">{t('courseAsg.submitted')}</p>
                </div>
                <div className="p-3 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30">
                  <p className="text-lg font-semibold text-[var(--semantic-warning)] tabular-nums">{late.length}</p>
                  <p className="text-[11px] text-[var(--semantic-warning)]">{t('courseAsg.late')}</p>
                </div>
                <div className="p-3 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30">
                  <p className="text-lg font-semibold text-[var(--semantic-danger)] tabular-nums">{Math.max(0, missing)}</p>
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
