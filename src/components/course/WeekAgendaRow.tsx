import React from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Circle,
  FileText,
  PlayCircle,
  Presentation,
  Radio,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import type { Course, LessonType, Submission } from '../../types/lms';
import { useI18n } from '../../i18n';
import type { TKey } from '../../i18n';
import {
  computeLiveSessionWindow,
  formatJakartaDateShort,
  formatJakartaTime24,
  isLiveResultsReleased,
} from '../../shared/liveClassHelpers';
import { isValidIsoDate } from '../../shared/calendarLayout';
import { resolveLecturerLiveAction } from '../../shared/courseWorkspaceHelpers';
import type { WeeklyAgendaItem } from '../../shared/weeklyOverview';
import { getStatusPillClasses, getStudentAssignmentStatus } from '../../utils/formatters';
import { DateTile } from './DateTile';

const BUTTON =
  'inline-flex items-center justify-center min-h-8 px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-45 disabled:cursor-not-allowed';
const BUTTON_QUIET = `${BUTTON} border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]`;
const BUTTON_LIVE = `${BUTTON} bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]`;

const LESSON_TYPE_KEYS: Record<LessonType, TKey> = {
  video: 'courseOv.type.video',
  slides: 'courseOv.type.slides',
  lab: 'courseOv.type.lab',
  reading: 'courseOv.type.reading',
};

function LessonIcon({ type }: { type: LessonType }) {
  const Icon = type === 'video' ? PlayCircle : type === 'slides' ? Presentation : FileText;
  return <Icon className="w-[18px] h-[18px] shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />;
}

interface RowProps {
  lead: React.ReactNode;
  title: string;
  struck?: boolean;
  meta: Array<React.ReactNode>;
  /** Makes the whole row clickable; the title stays the keyboard target. */
  onOpen?: () => void;
  /** Status shown before the arrow; part of the clickable row. */
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}

const Row: React.FC<RowProps> = ({ lead, title, struck = false, meta, onOpen, badge, actions }) => {
  const titleClass = `max-w-full text-left text-sm font-semibold leading-snug text-[var(--text-ink)] line-clamp-2 ${
    struck ? 'line-through opacity-65' : ''
  }`;
  const shownMeta = meta.filter(Boolean);
  return (
    <div
      onClick={onOpen}
      className={`flex items-center gap-3 py-2.5 border-t border-[var(--border-subtle)] ${
        onOpen ? 'cursor-pointer group' : ''
      }`}
    >
      {lead}
      <div className="min-w-0 flex-1 flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
        <div className="min-w-0 max-w-full sm:flex-1">
          {onOpen ? (
            <button type="button" className={`${titleClass} cursor-pointer group-hover:text-[var(--brand-text)]`}>
              {title}
            </button>
          ) : (
            <p className={titleClass}>{title}</p>
          )}
          {shownMeta.length > 0 && (
            <p className="text-xs text-[var(--text-ink-3)] tabular-nums">
              {shownMeta.map((part, i) => (
                <React.Fragment key={i}>
                  {i > 0 && <span aria-hidden="true"> · </span>}
                  {part}
                </React.Fragment>
              ))}
            </p>
          )}
        </div>
        {badge}
      </div>
      {actions && (
        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
          {actions}
        </div>
      )}
      {onOpen && !actions && (
        <ChevronRight className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
      )}
    </div>
  );
};

interface WeekAgendaRowProps {
  course: Course;
  item: WeeklyAgendaItem;
  now: Date;
  /** Name the class on items when several classes are shown together. */
  showClass: boolean;
  /** Repeat the date on a class only when the week has more than one meeting. */
  showMeetingDate: boolean;
  submission?: Submission;
}

export const WeekAgendaRow: React.FC<WeekAgendaRowProps> = ({
  course,
  item,
  now,
  showClass,
  showMeetingDate,
  submission,
}) => {
  const { role, currentStudent, navigate, checkInLiveSession, toggleLessonComplete } = useLMS();
  const { t, locale } = useI18n();
  const displayLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';
  const isLecturer = role === 'dosen';
  const className =
    showClass && item.kind !== 'lesson' && item.sectionName
      ? t('sections.label', { name: item.sectionName })
      : null;

  if (item.kind === 'live_session') {
    const { session } = item;
    const win = computeLiveSessionWindow(session, now, displayLocale);
    const myAttempt = session.attempts[currentStudent.id];
    const open = () => {
      if (!isLecturer && session.status !== 'cancelled' && !myAttempt && win.joinWindowOpen) {
        checkInLiveSession(session.id);
      }
      navigate({ view: 'live_class', courseId: course.id, sessionId: session.id });
    };
    const state = win.isCancelled
      ? t('courseLive.status.cancelled')
      : win.isCompleted
      ? t('weeklyOv.status.completed')
      : null;

    let actions: React.ReactNode;
    if (isLecturer) {
      const showResults = resolveLecturerLiveAction(session, now) === 'results';
      actions = (
        <div className="flex items-center gap-2">
          {!showResults && (
            <button
              type="button"
              className={BUTTON_QUIET}
              onClick={() => navigate({ view: 'builder', courseId: course.id, sessionId: session.id })}
            >
              {t('common.edit')}
            </button>
          )}
          <button type="button" className={win.classWindowOpen ? BUTTON_LIVE : BUTTON_QUIET} onClick={open}>
            {t(showResults ? 'courseLive.viewResults' : 'courseWs.stripMonitorLive')}
          </button>
        </div>
      );
    } else {
      actions = (
        <button
          type="button"
          disabled={session.status === 'draft'}
          className={win.joinWindowOpen ? BUTTON_LIVE : BUTTON_QUIET}
          onClick={open}
        >
          {win.joinWindowOpen
            ? t('weeklyOv.agenda.joinNow')
            : isLiveResultsReleased(session, myAttempt)
            ? t('courseLive.viewResults')
            : myAttempt
            ? t('courseLive.continueActivity')
            : t('courseLive.openPreview')}
        </button>
      );
    }

    return (
      <Row
        lead={
          <Radio
            className={`w-[18px] h-[18px] shrink-0 ${
              win.classWindowOpen ? 'text-[var(--semantic-success)]' : 'text-[var(--text-ink-3)]'
            }`}
            aria-hidden="true"
          />
        }
        title={session.title}
        struck={win.isCancelled}
        meta={[
          className,
          // A cancelled class has no calendar tile, so its date is only known here.
          (showMeetingDate || win.isCancelled) &&
            `${formatJakartaDateShort(session.scheduledDate, displayLocale)} ${formatJakartaTime24(session.startTime)}`,
          state,
        ]}
        actions={actions}
      />
    );
  }

  if (item.kind === 'attendance') {
    const { attendance } = item;
    const marks = Object.values(attendance.records);
    const present = marks.filter((st) => st === 'present' || st === 'late').length;
    return (
      <Row
        lead={<CalendarCheck className="w-[18px] h-[18px] shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />}
        title={attendance.title || t('weeklyOv.attendance.label')}
        meta={[
          className,
          showMeetingDate && formatJakartaDateShort(attendance.date, displayLocale),
          isLecturer &&
            marks.length > 0 &&
            t('weeklyOv.attendance.recorded', { present, total: marks.length }),
        ]}
        onOpen={
          isLecturer
            ? () =>
                navigate({ view: 'course', courseId: course.id, tab: 'mahasiswa', rosterSubTab: 'attendance' })
            : undefined
        }
      />
    );
  }

  if (item.kind === 'lesson') {
    const { lesson } = item;
    return (
      <Row
        lead={
          isLecturer ? (
            <LessonIcon type={lesson.type} />
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleLessonComplete(lesson.id);
              }}
              aria-label={lesson.completed ? t('courseOv.completed') : t('courseOv.markComplete')}
              className={`-m-2.5 p-2.5 shrink-0 transition-colors ${
                lesson.completed
                  ? 'text-[var(--semantic-success)]'
                  : 'text-[var(--text-ink-3)] hover:text-[var(--semantic-success)]'
              }`}
            >
              {lesson.completed ? (
                <CheckCircle2 className="w-[18px] h-[18px]" />
              ) : (
                <Circle className="w-[18px] h-[18px]" />
              )}
            </button>
          )
        }
        title={lesson.title}
        meta={[
          t(LESSON_TYPE_KEYS[lesson.type] ?? 'courseOv.type.reading'),
          lesson.duration,
          isLecturer &&
            t('courseOv.readCount', { read: lesson.studentsCompletedCount, total: course.enrolledCount }),
        ]}
        onOpen={() => navigate({ view: 'lesson', courseId: course.id, lessonId: lesson.id })}
        actions={
          isLecturer ? (
            <button
              type="button"
              className={BUTTON_QUIET}
              onClick={() =>
                navigate({ view: 'builder', courseId: course.id, targetType: 'lesson', targetId: lesson.id })
              }
            >
              {t('common.edit')}
            </button>
          ) : undefined
        }
      />
    );
  }

  const { assignment, lecturerStats: stats } = item;
  const status = isLecturer ? null : getStudentAssignmentStatus(assignment, submission);
  const dueTime = assignment.dueTime ? formatJakartaTime24(assignment.dueTime) : null;
  return (
    <Row
      lead={
        isValidIsoDate(assignment.dueDate) ? (
          <DateTile dateIso={assignment.dueDate} tone={status?.tone === 'rose' ? 'accent' : 'neutral'} />
        ) : null
      }
      title={assignment.title}
      meta={[
        item.isQuiz ? t('weeklyOv.assignment.quiz') : t('weeklyOv.assignment.task'),
        className,
        dueTime && t('weeklyOv.assignment.dueAt', { time: dueTime }),
        isLecturer && !assignment.published && t('weeklyOv.assignment.draft'),
        stats &&
          t('weeklyOv.assignment.submitted', { submitted: stats.submittedCount, total: stats.totalStudents }),
        stats && stats.needsGradingCount > 0 && (
          <span className="font-semibold text-[var(--semantic-warning)]">
            {t('weeklyOv.assignment.needsGrading', { count: stats.needsGradingCount })}
          </span>
        ),
      ]}
      onOpen={() =>
        navigate(
          isLecturer
            ? { view: 'tugas', tab: 'perlu_dinilai', courseId: course.id, assignmentId: assignment.id }
            : { view: 'assignment', courseId: course.id, assignmentId: assignment.id }
        )
      }
      badge={
        status ? (
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${getStatusPillClasses(
              status.tone
            )}`}
          >
            {status.label}
          </span>
        ) : undefined
      }
    />
  );
};
