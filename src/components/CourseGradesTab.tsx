import React, { useMemo } from 'react';
import { History } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, GradeReleaseAction } from '../types/lms';
import { formatIsoTimestamp } from '../utils/formatters';
import { buildCourseGradebook } from '../shared/gradebook';
import { withStudentSections } from '../shared/gradebookClassView';
import { useCourseSections } from './course/useCourseSections';
import { useStudentClasses } from './course/useStudentClasses';
import { useT, type TKey } from '../i18n';
import { GradebookLecturerGrid } from './gradebook/GradebookLecturerGrid';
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
    releaseHistory,
    navigate,
  } = useLMS();
  const t = useT();
  const isLecturer = role === 'dosen';
  // Class data is lecturer-only; students never request it.
  const { sections } = useCourseSections(course.id, isLecturer);
  const studentClasses = useStudentClasses(course.id, isLecturer);

  const courseHistory = useMemo(
    () => releaseHistory.filter((h) => h.courseId === course.id),
    [releaseHistory, course.id]
  );

  const ledger = useMemo(() => {
    if (role !== 'dosen' && role !== 'mahasiswa') return null;
    const studentList =
      role === 'mahasiswa'
        ? students.some((s) => s.id === currentStudent.id)
          ? students
          : [currentStudent]
        : students;
    return buildCourseGradebook({
      course,
      students: studentList,
      assignments,
      submissions,
      liveSessions,
      attendance,
      persistedColumns: gradebookColumns,
      persistedEntries: gradebookEntries,
      viewerRole: role,
      viewerStudentId: role === 'mahasiswa' ? currentStudent.id : undefined,
    });
  }, [
    role,
    course,
    students,
    currentStudent,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
  ]);

  const classLedger = useMemo(
    () => (ledger && isLecturer ? withStudentSections(ledger, studentClasses) : ledger),
    [ledger, isLecturer, studentClasses]
  );

  if (!ledger || !classLedger) {
    return null;
  }

  if (role === 'mahasiswa') {
    return (
      <GradebookStudentView
        course={course}
        ledger={ledger}
        onOpenAssignment={(assignmentId) =>
          navigate({ view: 'assignment', courseId: course.id, assignmentId })
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <GradebookLecturerGrid course={course} ledger={classLedger} sections={sections} />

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
