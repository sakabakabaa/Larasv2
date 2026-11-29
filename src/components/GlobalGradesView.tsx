import React from 'react';
import { ArrowRight, CheckCircle2, ClipboardCheck, GraduationCap } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT } from '../i18n';
import { percentToIndonesianGrade } from '../shared/gradebook';
import { EmptyState, ForbiddenState } from './states';

export const GlobalGradesView: React.FC = () => {
  const {
    role,
    courses,
    submissions,
    currentStudent,
    getCourseStudentAverage,
    getNeedsGradingQueue,
    navigate,
  } = useLMS();
  const t = useT();

  if (role === 'admin') {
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
            {t('grades.term')}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-ink)] mt-1">
            {role === 'dosen' ? t('grades.titleAll') : t('grades.titleMine')}
          </h1>
        </div>
        {role === 'mahasiswa' && overallAvg !== null && overallGrade && (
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
            const queueCount = getNeedsGradingQueue(course.id).length;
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
                      {course.code} · {course.semester}
                    </p>
                    <h2 className="text-base font-semibold text-[var(--text-ink)] truncate">{course.title}</h2>
                    {role === 'mahasiswa' && unreadFeedback > 0 && (
                      <p className="text-xs text-[var(--brand-text)] font-medium mt-0.5">
                        {t('grades.unreadFeedback', { count: unreadFeedback })}
                      </p>
                    )}
                    {role === 'mahasiswa' && myHiddenGraded && (
                      <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                        {t('grades.awaitingRelease')}
                      </p>
                    )}
                  </div>
                </div>

                {role === 'mahasiswa' ? (
                  <div className="flex items-center gap-4 shrink-0">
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
                    <ArrowRight className="w-4 h-4 text-[var(--text-ink-3)]" />
                  </div>
                ) : (
                  <div className="flex items-center gap-3 shrink-0">
                    {queueCount > 0 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId: course.id });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30/80 hover:bg-[var(--semantic-warning-tint)] whitespace-nowrap"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        {t('grades.gradeCount', { count: queueCount })}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--semantic-success)]">
                        <CheckCircle2 className="w-4 h-4" />
                        {t('tugas.graded')}
                      </span>
                    )}
                    <ArrowRight className="w-4 h-4 text-[var(--text-ink-3)]" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
