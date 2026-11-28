import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  MessageSquare,
  XCircle,
} from 'lucide-react';
import type { Course, LiveClassSession, LiveStudentAttempt } from '../../types/lms';
import {
  computeOpenEndedElementScores,
  countActivityProgress,
  evaluateSingleElement,
  formatJakartaDateShort,
  formatJakartaTime24,
  isAttemptLecturerGraded,
} from '../../shared/liveClassHelpers';
import { scoreLiveAnswers } from '../../shared/liveScoring';
import { ActivityElementRenderer } from '../ActivityElementRenderer';
import { BackButton } from '../ui/BackButton';
import { useI18n } from '../../i18n';

interface StudentResultsViewProps {
  course: Course;
  session: LiveClassSession;
  attempt: LiveStudentAttempt;
  showSubtitles: boolean;
  onBackToSchedule: () => void;
  onGoToMaterials: () => void;
}

export const StudentResultsView: React.FC<StudentResultsViewProps> = ({
  course,
  session,
  attempt,
  showSubtitles,
  onBackToSchedule,
  onGoToMaterials,
}) => {
  const { t, locale, formatNumber } = useI18n();
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const totalPoints = session.elements.reduce((acc, el) => acc + el.points, 0);
  const autoScore = scoreLiveAnswers(session.elements, attempt.answers);
  const progress = countActivityProgress(session.elements, attempt.answers);
  const lecturerGraded = isAttemptLecturerGraded(attempt);
  const openEndedScores = computeOpenEndedElementScores(session.elements, attempt);

  const evaluations = session.elements.map((el) => ({
    element: el,
    evalResult: evaluateSingleElement(el, attempt.answers[el.id], {
      lecturerGraded,
      openEndedScore: openEndedScores[el.id],
    }),
  }));
  const autoCorrectCount = evaluations.filter((item) => item.evalResult.isCorrect === true).length;
  // Until the lecturer grades, open-ended answers are not scored (the activity list shows them as
  // "awaiting"), so the headline score must only count what has actually been graded.
  const awaitingCount = evaluations.filter((item) => item.evalResult.awaitingGrading).length;
  const provisional = !lecturerGraded && awaitingCount > 0;
  const finalScore = provisional
    ? evaluations.reduce((sum, item) => sum + item.evalResult.earned, 0)
    : (attempt.score ?? autoScore);
  const accuracyPct = totalPoints > 0 ? Math.round((finalScore / totalPoints) * 100) : 100;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6 overflow-x-hidden">
      {/* Slim top header (not sticky) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton
          fallback={{ view: 'course', courseId: course.id, tab: 'jadwal' }}
          variant="link"
        />
        <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
          {formatJakartaDateShort(session.scheduledDate, localeKey)} · {formatJakartaTime24(session.startTime)}
        </span>
      </div>

      {/* Hero + Score KPIs */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-text)]">
            {t('liveClass.results.title')}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-ink)]">{session.title}</h1>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <p className="text-xs text-[var(--text-ink-3)]">{t(provisional ? 'liveClass.results.kpiScoreProvisional' : 'liveClass.results.kpiScore')}</p>
            <p className="mt-1 text-lg font-bold font-mono-tabular text-[var(--text-ink)]">
              {formatNumber(finalScore)} / {formatNumber(totalPoints)}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <p className="text-xs text-[var(--text-ink-3)]">{t('liveClass.results.kpiAccuracy')}</p>
            <p className="mt-1 text-lg font-bold font-mono-tabular text-[var(--semantic-success)]">
              {accuracyPct}%
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <p className="text-xs text-[var(--text-ink-3)]">{t('liveClass.results.kpiCompleted')}</p>
            <p className="mt-1 text-lg font-bold font-mono-tabular text-[var(--text-ink)]">
              {progress.doneRequired} / {progress.totalRequired}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <p className="text-xs text-[var(--text-ink-3)]">{t('liveClass.results.kpiSubmitted')}</p>
            <p className="mt-1 text-lg font-bold font-mono-tabular text-[var(--text-ink)]">
              {attempt.submittedAt ? formatJakartaTime24(attempt.submittedAt) : '—'}
            </p>
          </div>
        </div>

        {/* Short recap */}
        <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
          <p className="text-xs font-semibold text-[var(--text-ink)]">
            {t('liveClass.results.recapTitle')}
          </p>
          <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">
            {t('liveClass.results.recapBody', {
              done: progress.doneRequired,
              total: progress.totalRequired,
              correct: autoCorrectCount,
            })}
          </p>
        </div>

        {provisional && (
          <p className="text-xs text-[var(--semantic-warning)]">
            {t('liveClass.results.provisionalNote', { count: awaitingCount })}
          </p>
        )}

        {/* Lecturer feedback */}
        {attempt.feedback && (
          <div className="p-4 rounded-xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 space-y-1.5">
            <p className="text-xs font-semibold text-[var(--semantic-success)] inline-flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5" />
              {t('liveClass.student.lecturerFeedback')}
            </p>
            <p className="text-sm text-[var(--text-ink)] leading-relaxed">{attempt.feedback}</p>
          </div>
        )}
      </section>

      {/* Activity list quick-jump */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">
          {t('liveClass.results.activityListTitle')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {evaluations.map(({ element, evalResult }, idx) => (
            <a
              key={element.id}
              href={`#result-el-${element.id}`}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)] text-xs transition-colors"
            >
              <span className="truncate text-[var(--text-ink)]">
                <span className="font-mono-tabular text-[var(--text-ink-3)] mr-1.5">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                {element.title}
              </span>
              {evalResult.isGradable &&
                (evalResult.awaitingGrading ? (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30">
                    <Clock className="w-3 h-3" />
                    {t('liveClass.results.awaitingGradingBadge')}
                  </span>
                ) : (
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 font-mono-tabular font-semibold ${
                      evalResult.isCorrect === true
                        ? 'text-[var(--semantic-success)]'
                        : evalResult.isCorrect === false
                        ? 'text-[var(--semantic-danger)]'
                        : 'text-[var(--text-ink-2)]'
                    }`}
                  >
                    {evalResult.isCorrect === true && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {evalResult.isCorrect === false && <XCircle className="w-3.5 h-3.5" />}
                    {evalResult.earned}/{evalResult.max}
                  </span>
                ))}
            </a>
          ))}
        </div>
      </section>

      {/* Per-question review with correct/wrong colours */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-[var(--text-ink)]">
          {t('liveClass.results.reviewHeading')}
        </h2>
        <div className="space-y-4">
          {evaluations.map(({ element, evalResult }, idx) => (
            <div key={element.id} id={`result-el-${element.id}`} className="space-y-2">
              {evalResult.isGradable && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
                  {evalResult.awaitingGrading ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30">
                      <Clock className="w-3 h-3" />
                      {t('liveClass.results.awaitingGradingBadge')}
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        evalResult.isCorrect === true
                          ? 'text-[var(--semantic-success)]'
                          : evalResult.isCorrect === false
                          ? 'text-[var(--semantic-danger)]'
                          : 'text-[var(--text-ink-2)]'
                      }`}
                    >
                      {evalResult.isCorrect === true && (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {t('liveClass.results.correctBadge')}
                        </>
                      )}
                      {evalResult.isCorrect === false && (
                        <>
                          <XCircle className="w-3.5 h-3.5" />
                          {t('liveClass.results.wrongBadge')}
                        </>
                      )}
                      {evalResult.isCorrect === null && t('liveClass.results.gradedBadge')}
                    </span>
                  )}
                  {!evalResult.awaitingGrading && (
                    <span className="font-mono-tabular text-[var(--text-ink-3)]">
                      {t('liveClass.scoreFractionPts', {
                        score: evalResult.earned,
                        total: evalResult.max,
                      })}
                    </span>
                  )}
                </div>
              )}
              <ActivityElementRenderer
                element={element}
                index={idx}
                value={attempt.answers[element.id]}
                readOnly
                showResults
                activityShowIndonesianSubtitle={showSubtitles}
              />
            </div>
          ))}
        </div>
      </section>

      {/* Next steps */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">
            {t('liveClass.results.nextStepsTitle')}
          </h2>
          <p className="text-xs sm:text-sm text-[var(--text-ink-2)]">
            {t('liveClass.results.nextStepsDesc')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onGoToMaterials}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            {t('liveClass.results.goToMaterials')}
          </button>
          <button
            type="button"
            onClick={onBackToSchedule}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white whitespace-nowrap"
          >
            <Calendar className="w-3.5 h-3.5" />
            {t('liveClass.results.goToSchedule')}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>
    </div>
  );
};
