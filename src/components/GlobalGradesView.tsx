import React, { useMemo } from 'react';
import { ArrowRight, GraduationCap, Loader2, Printer } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT } from '../i18n';
import {
  buildCourseGradebook,
  percentToIndonesianGrade,
  type CourseGradebookLedger,
} from '../shared/gradebook';
import { resolveCurrentTerm } from '../shared/academicSchedule';
import { formatCourseTerm, normalizeSemesterLabel, todayIsoLocal } from '../shared/courseOverview';
import { EmptyState, ForbiddenState } from './states';
import { useStudentReportCardPrint } from './gradebook/useStudentReportCardPrint';

export const GlobalGradesView: React.FC = () => {
  const {
    role,
    courses,
    academicTerms,
    students,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
    classGradebooks,
    studentSectionsByCourse,
    currentStudent,
    getCourseStudentAverage,
    navigate,
  } = useLMS();
  const t = useT();
  const today = useMemo(() => todayIsoLocal(), []);
  const termsById = useMemo(
    () => new Map(academicTerms.map((term) => [term.id, term])),
    [academicTerms]
  );
  const currentTermLabel = useMemo(() => {
    const active = resolveCurrentTerm(academicTerms, today);
    if (active) return normalizeSemesterLabel(active, null);
    return t('grades.term');
  }, [academicTerms, today, t]);
  const {
    busyCourseId,
    getPrintAvailability,
    triggerPrint,
    printSheetPortal,
  } = useStudentReportCardPrint();

  const ledgersByCourseId = useMemo(() => {
    const map = new Map<string, CourseGradebookLedger>();
    if (role !== 'mahasiswa' || !currentStudent?.id) return map;

    const baseList = students.some((s) => s.id === currentStudent.id)
      ? students
      : [currentStudent];

    for (const course of courses) {
      const sectionMap = studentSectionsByCourse[course.id] ?? {};
      const studentList = baseList.map((s) => {
        const assigned = sectionMap[s.id];
        return assigned
          ? { ...s, sectionId: assigned.sectionId, sectionName: assigned.sectionName }
          : s;
      });
      const ledger = buildCourseGradebook({
        course,
        students: studentList,
        assignments,
        submissions,
        liveSessions,
        attendance,
        persistedColumns: gradebookColumns,
        persistedEntries: gradebookEntries,
        classGradebooks,
        viewerRole: 'mahasiswa',
        viewerStudentId: currentStudent.id,
      });
      map.set(course.id, ledger);
    }

    return map;
  }, [
    role,
    courses,
    students,
    currentStudent,
    studentSectionsByCourse,
    assignments,
    submissions,
    liveSessions,
    attendance,
    gradebookColumns,
    gradebookEntries,
    classGradebooks,
  ]);

  if (role !== 'mahasiswa') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const studentAverages = courses
    .map((c) => getCourseStudentAverage(c.id))
    .filter((v): v is number => v !== null);
  const overallAvg =
    studentAverages.length > 0
      ? Math.round((studentAverages.reduce((a, b) => a + b, 0) / studentAverages.length) * 10) / 10
      : null;
  const overallGrade = overallAvg !== null ? percentToIndonesianGrade(overallAvg) : null;

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            {currentTermLabel}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-ink)] mt-1">
            {t('grades.titleMine')}
          </h1>
        </div>
        {overallAvg !== null && overallGrade && (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-4 py-2.5 text-right">
            <p className="text-[11px] uppercase tracking-wider text-[var(--text-ink-3)]">{t('grades.officialAvg')}</p>
            <p className="text-xl font-mono font-semibold text-[var(--text-ink)] tabular-nums">
              {overallAvg}% ({overallGrade.letter} · {overallGrade.mutu.toFixed(2)})
            </p>
          </div>
        )}
      </header>

      {courses.length === 0 ? (
        <EmptyState
          title={t('grades.emptyTitle')}
          description={t('grades.emptyDescription')}
          icon={GraduationCap}
          action={{
            label: t('grades.viewCourses'),
            onClick: () => navigate({ view: 'kelas' }),
          }}
        />
      ) : (
        <div className="space-y-3">
          {courses.map((course) => {
            const avg = getCourseStudentAverage(course.id);
            const courseGrade = avg !== null ? percentToIndonesianGrade(avg) : null;
            const myReleased = submissions.filter(
              (s) => s.courseId === course.id && s.studentId === currentStudent.id && s.released
            );
            const myHiddenGraded = submissions.some(
              (s) =>
                s.courseId === course.id &&
                s.studentId === currentStudent.id &&
                s.status === 'graded' &&
                !s.released
            );
            const unreadFeedback = myReleased.filter((s) => s.feedback && !s.feedbackReadAt).length;
            const courseLedger = ledgersByCourseId.get(course.id) ?? null;
            const printAvailability = getPrintAvailability(courseLedger);
            const isPrintingThisCourse = busyCourseId === course.id;
            const printDisabledTooltip = !printAvailability.canPrint
              ? printAvailability.reason === 'no_published'
                ? t('penilaian.reportCard.studentPrintDisabledNoPublished')
                : t('penilaian.reportCard.studentPrintDisabledNoRow')
              : undefined;

            return (
              <div
                key={course.id}
                onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'nilai' })}
                className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 hover:border-[var(--border-strong)] transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span
                    className="w-3 h-10 rounded-full shrink-0"
                    style={{ backgroundColor: course.accentColor }}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-[var(--text-ink-3)]">
                      {course.code} · {formatCourseTerm(course, termsById)}
                    </p>
                    <h2 className="text-base font-semibold text-[var(--text-ink)] truncate">{course.title}</h2>
                    {unreadFeedback > 0 && (
                      <p className="text-xs text-[var(--brand-text)] font-medium mt-0.5">
                        {t('grades.unreadFeedback', { count: unreadFeedback })}
                      </p>
                    )}
                    {myHiddenGraded && (
                      <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                        {t('grades.awaitingRelease')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerPrint(course, courseLedger);
                    }}
                    disabled={!printAvailability.canPrint || isPrintingThisCourse}
                    title={printDisabledTooltip}
                    aria-label={t('penilaian.reportCard.studentPrintCourseAria', {
                      course: course.title,
                    })}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {isPrintingThisCourse ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    ) : (
                      <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{t('penilaian.reportCard.studentPrintShort')}</span>
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                        {avg !== null ? `${avg}%` : '-'}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-[var(--text-ink-3)]">
                        {courseGrade
                          ? `${courseGrade.letter} · ${courseGrade.mutu.toFixed(2)}`
                          : t('courseGrades.hiddenUntilReleased')}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--text-ink-3)]" aria-hidden="true" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {printSheetPortal}
    </div>
  );
};
