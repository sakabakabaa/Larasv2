import React, { useEffect, useMemo } from 'react';
import { History } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, GradeReleaseAction } from '../types/lms';
import { formatIsoTimestamp } from '../utils/formatters';
import { buildCourseGradebook } from '../shared/gradebook';
import { useT, type TKey } from '../i18n';
import { DesktopOnlyGate } from './workspace';
import { PenilaianWorkspace } from './penilaian';
import { GradebookStudentView } from './gradebook/GradebookStudentView';

const RELEASE_ACTION_KEY: Record<GradeReleaseAction, TKey> = {
  publish: 'courseGrades.release.publish',
  republish: 'courseGrades.release.republish',
  unrelease: 'courseGrades.release.unrelease',
  post_release_edit: 'courseGrades.release.postReleaseEdit',
};

export const CourseGradesTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
    students,
    currentStudent,
    studentSectionsByCourse,
    releaseHistory,
    markNotificationTargetSeen,
    navigate,
  } = useLMS();
  const t = useT();

  useEffect(() => {
    if (role !== 'mahasiswa') return;
    void markNotificationTargetSeen('gradebook_published', course.id);
  }, [role, course.id, markNotificationTargetSeen]);

  const courseHistory = useMemo(
    () => releaseHistory.filter((h) => h.courseId === course.id),
    [releaseHistory, course.id]
  );

  const studentLedger = useMemo(() => {
    if (role !== 'mahasiswa') return null;
    const sectionMap = studentSectionsByCourse[course.id] ?? {};
    const baseList = students.some((s) => s.id === currentStudent.id)
      ? students
      : [currentStudent];
    const studentList = baseList.map((s) => {
      const assigned = sectionMap[s.id];
      return assigned
        ? { ...s, sectionId: assigned.sectionId, sectionName: assigned.sectionName }
        : s;
    });
    return buildCourseGradebook({
      course,
      students: studentList,
      assignments,
      submissions,
      liveSessions,
      attendance,
      persistedColumns: gradebookColumns,
      persistedEntries: gradebookEntries,
      viewerRole: 'mahasiswa',
      viewerStudentId: currentStudent.id,
    });
  }, [
    role,
    course,
    students,
    currentStudent,
    studentSectionsByCourse,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
  ]);

  const courseAssignments = useMemo(
    () => assignments.filter((a) => a.courseId === course.id),
    [assignments, course.id]
  );

  const studentSubmissions = useMemo(
    () =>
      submissions.filter(
        (s) => s.courseId === course.id && s.studentId === currentStudent.id
      ),
    [submissions, course.id, currentStudent.id]
  );

  const courseLiveSessions = useMemo(
    () => liveSessions.filter((s) => s.courseId === course.id),
    [liveSessions, course.id]
  );

  const courseAttendance = useMemo(
    () => attendance.filter((a) => a.courseId === course.id),
    [attendance, course.id]
  );

  if (role === 'mahasiswa') {
    if (!studentLedger) return null;
    return (
      <GradebookStudentView
        course={course}
        ledger={studentLedger}
        assignments={courseAssignments}
        submissions={studentSubmissions}
        liveSessions={courseLiveSessions}
        attendance={courseAttendance}
        studentId={currentStudent.id}
        onOpenAssignment={(assignmentId) =>
          navigate({ view: 'assignment', courseId: course.id, assignmentId })
        }
        onOpenLiveSession={(sessionId) =>
          navigate({ view: 'live_class', courseId: course.id, sessionId })
        }
      />
    );
  }

  if (role !== 'dosen' && role !== 'admin') {
    return null;
  }

  return (
    <div className="space-y-6">
      <DesktopOnlyGate
        name={t('workspace.desktopOnly.namePenilaian')}
        backFallback={{ view: 'course', courseId: course.id, tab: 'materi' }}
      >
        <PenilaianWorkspace embeddedCourseId={course.id} />
      </DesktopOnlyGate>

      {/* Release History */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
          <History className="w-4 h-4 text-[var(--text-ink-3)]" />
          {t('courseGrades.historyTitle')}
        </h3>
        {courseHistory.length === 0 ? (
          <p className="text-xs text-[var(--text-ink-3)]">{t('courseGrades.historyEmpty')}</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {courseHistory.map((h) => {
              const actionCls =
                h.action === 'unrelease'
                  ? 'text-[var(--semantic-danger)]'
                  : h.action === 'post_release_edit'
                  ? 'text-[var(--semantic-warning)]'
                  : h.action === 'republish'
                  ? 'text-[var(--brand-text)]'
                  : 'text-[var(--semantic-success)]';
              return (
                <div
                  key={h.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`font-semibold uppercase text-[10px] tracking-wider ${actionCls}`}>
                        {t(RELEASE_ACTION_KEY[h.action ?? 'publish'])}
                      </span>
                      <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>
                      <p className="text-[var(--text-ink-2)]">
                        <strong>{h.assignmentTitle}</strong> ·{' '}
                        {t('courseGrades.releasedBy', { count: h.count, by: h.releasedBy })}
                      </p>
                    </div>
                    {h.details && (
                      <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{h.details}</p>
                    )}
                  </div>
                  <span className="text-[var(--text-ink-3)] font-mono tabular-nums whitespace-nowrap">
                    {formatIsoTimestamp(h.releasedAt)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
