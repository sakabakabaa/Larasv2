import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Info,
  MessageSquare,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceStatus,
  Course,
  Lesson,
  LiveClassSession,
  LiveStudentAttempt,
} from '../../types/lms';
import {
  computeOpenEndedElementScores,
  countActivityProgress,
  evaluateSingleElement,
  formatJakartaDateShort,
  formatJakartaTime24,
  isAttemptLecturerGraded,
  isOpenEndedElement,
} from '../../shared/liveClassHelpers';
import {
  buildLiveElementScriptMarks,
  extractWrittenLiveAnswerText,
  isWrittenLiveElement,
} from '../../shared/liveAiGrading';
import { scoreLiveAnswers } from '../../shared/liveScoring';
import { groupIntoActivities } from '../../shared/activities';
import { ActivityElementRenderer } from '../ActivityElementRenderer';
import { MarkedAnswerScript } from '../grading/MarkedAnswerScript';
import { BackButton } from '../ui/BackButton';
import { ConfettiCongratulation } from '../notifications/ConfettiCongratulation';
import { isPerfectScoreAchievement } from '../../shared/notifications';
import { useLMS } from '../../context/LMSContext';
import { useI18n, type TranslationKey } from '../../i18n';
import { AttendanceStatusBadge } from '../attendance/AttendanceStatusMark';

interface StudentResultsViewProps {
  course: Course;
  session: LiveClassSession;
  attempt: LiveStudentAttempt;
  showSubtitles: boolean;
  attendanceStatus?: AttendanceStatus;
  matchingLesson?: Lesson;
  onOpenLesson?: (lessonId: string) => void;
  onBackToSchedule: () => void;
  onGoToMaterials: () => void;
}

const ATTENDANCE_LABEL_KEY: Record<AttendanceStatus, TranslationKey> = {
  present: 'liveClass.lecturer.attendancePresent',
  late: 'liveClass.lecturer.attendanceLate',
  excused: 'liveClass.lecturer.attendanceExcused',
  absent: 'liveClass.lecturer.attendanceAbsent',
};

export const StudentResultsView: React.FC<StudentResultsViewProps> = ({
  course,
  session,
  attempt,
  showSubtitles,
  attendanceStatus,
  matchingLesson,
  onOpenLesson,
  onBackToSchedule,
  onGoToMaterials,
}) => {
  const { t, locale, formatNumber } = useI18n();
  const { authUser, role } = useLMS();
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const noopAsync = async () => {};

  const totalPoints = session.elements.reduce((acc, el) => acc + el.points, 0);
  const autoScore = scoreLiveAnswers(session.elements, attempt.answers);
  const progress = countActivityProgress(session.elements, attempt.answers);
  const lecturerGraded = isAttemptLecturerGraded(attempt);
  const openEndedScores = computeOpenEndedElementScores(session.elements, attempt);
  const resultsReleased = Boolean(session.resultsReleasedAt);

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

  // Compact score split: auto-graded objective items vs lecturer-graded open-ended items
  const autoItems = evaluations.filter(
    (item) => item.evalResult.isGradable && !isOpenEndedElement(item.element)
  );
  const manualItems = evaluations.filter(
    (item) => item.evalResult.isGradable && isOpenEndedElement(item.element)
  );
  const autoEarned = autoItems.reduce((sum, item) => sum + item.evalResult.earned, 0);
  const autoMax = autoItems.reduce((sum, item) => sum + item.evalResult.max, 0);
  const manualEarned = manualItems.reduce((sum, item) => sum + item.evalResult.earned, 0);
  const manualMax = manualItems.reduce((sum, item) => sum + item.evalResult.max, 0);
  const hasManualAwaiting = manualItems.some((item) => item.evalResult.awaitingGrading);

  // Group per-element evaluations by activity (legacy sessions: one element per activity).
  const groups = groupIntoActivities(session.elements, session.activities, { legacy: 'per-element' });
  const evalById = new Map(evaluations.map((item) => [item.element.id, item]));
  const groupSummaries = groups.map((group) => {
    const items = group.elements
      .map((el) => evalById.get(el.id))
      .filter((item): item is (typeof evaluations)[number] => Boolean(item));
    const gradable = items.filter((item) => item.evalResult.isGradable);
    return {
      group,
      items,
      hasGradable: gradable.length > 0,
      earned: gradable.reduce((sum, item) => sum + item.evalResult.earned, 0),
      max: gradable.reduce((sum, item) => sum + item.evalResult.max, 0),
      awaiting: gradable.filter((item) => item.evalResult.awaitingGrading).length,
    };
  });

  const attendanceLabel = attendanceStatus ? t(ATTENDANCE_LABEL_KEY[attendanceStatus]) : '';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6 overflow-x-hidden">
      {/* Slim top header (not sticky) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton
          fallback={{ view: 'course', courseId: course.id, tab: 'materi' }}
          variant="link"
        />
        <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
          {formatJakartaDateShort(session.scheduledDate, localeKey)} · {formatJakartaTime24(session.startTime)}
        </span>
      </div>

      {/* Hero + Score KPIs */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-text)]">
              {t('liveClass.results.title')}
            </p>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border-[var(--border-subtle)]">
              <CheckCircle2 className="w-3 h-3 text-[var(--semantic-success)] shrink-0" aria-hidden="true" />
              {t('liveClass.results.submittedReleasedBadge')}
            </span>
            {attendanceStatus && (
              <AttendanceStatusBadge
                status={attendanceStatus}
                label={attendanceLabel}
                ariaLabel={t('liveClass.results.attendanceAria', { status: attendanceLabel })}
              />
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-ink)]">{session.title}</h1>
        </div>

        {role === 'mahasiswa' &&
          isPerfectScoreAchievement({
            released: resultsReleased,
            score: finalScore,
            maxPoints: totalPoints,
            provisional,
          }) && (
            <ConfettiCongratulation
              studentId={authUser?.id ?? attempt.studentId}
              studentName={authUser?.name ?? ''}
              targetKey={`live_session:${session.id}`}
              workTitle={session.title}
            />
          )}

        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              <p className="text-xs text-[var(--text-ink-3)]">
                {t(provisional ? 'liveClass.results.kpiScoreProvisional' : 'liveClass.results.kpiScore')}
              </p>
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
                {attempt.submittedAt ? formatJakartaTime24(attempt.submittedAt) : '-'}
              </p>
            </div>
          </div>

          {/* Compact 1-line score split (auto-graded vs lecturer-graded) */}
          {(autoMax > 0 || manualMax > 0) && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-[var(--text-ink-2)] px-0.5">
              {autoMax > 0 && (
                <span className="font-mono-tabular">
                  {t('liveClass.results.scoreBreakdownAuto', {
                    earned: formatNumber(autoEarned),
                    max: formatNumber(autoMax),
                  })}
                </span>
              )}
              {autoMax > 0 && manualMax > 0 && (
                <span className="text-[var(--border-strong)]" aria-hidden="true">
                  ·
                </span>
              )}
              {manualMax > 0 && (
                <span className="font-mono-tabular">
                  {hasManualAwaiting
                    ? t('liveClass.results.scoreBreakdownLecturerPending', {
                        max: formatNumber(manualMax),
                      })
                    : t('liveClass.results.scoreBreakdownLecturer', {
                        earned: formatNumber(manualEarned),
                        max: formatNumber(manualMax),
                      })}
                </span>
              )}
              {hasManualAwaiting && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30">
                  <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  {t('liveClass.results.awaitingReviewBadge')}
                </span>
              )}
            </div>
          )}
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
          {groupSummaries.map(({ group, items, hasGradable, earned, max, awaiting }) => {
            const single = items.length === 1;
            const only = single ? items[0].evalResult : null;
            const anchor = single ? `#result-el-${items[0].element.id}` : `#result-act-${group.id}`;
            return (
              <a
                key={group.id}
                href={anchor}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)] text-xs transition-colors"
              >
                <span className="truncate text-[var(--text-ink)]">
                  <span className="font-mono-tabular text-[var(--text-ink-3)] mr-1.5">
                    {String(group.index + 1).padStart(2, '0')}
                  </span>
                  {group.title}
                </span>
                {hasGradable &&
                  (awaiting > 0 && (single || earned === 0) ? (
                    <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30">
                      <Clock className="w-3 h-3" />
                      {t('liveClass.results.awaitingGradingBadge')}
                    </span>
                  ) : (
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 font-mono-tabular font-semibold ${
                        only?.isCorrect === true
                          ? 'text-[var(--semantic-success)]'
                          : only?.isCorrect === false
                          ? 'text-[var(--semantic-danger)]'
                          : 'text-[var(--text-ink-2)]'
                      }`}
                    >
                      {only?.isCorrect === true && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {only?.isCorrect === false && <XCircle className="w-3.5 h-3.5" />}
                      {earned}/{max}
                    </span>
                  ))}
              </a>
            );
          })}
        </div>
      </section>

      {/* Per-question review with correct/wrong colours */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-[var(--text-ink)]">
          {t('liveClass.results.reviewHeading')}
        </h2>
        <div className="space-y-4">
          {groupSummaries.map(({ group, items, hasGradable, earned, max, awaiting }) => {
            const multi = items.length > 1;
            const blocks = items.map(({ element, evalResult }) => {
              const isAutoItem = !isOpenEndedElement(element);
              const trimmedExplanation = element.explanation?.trim() ?? '';
              const showAutoExplanation =
                resultsReleased && isAutoItem && trimmedExplanation.length > 0;
              const lecturerAnnotations =
                resultsReleased && isWrittenLiveElement(element)
                  ? attempt.annotations?.[element.id] ?? []
                  : [];
              const writtenAnswerText =
                lecturerAnnotations.length > 0
                  ? extractWrittenLiveAnswerText(element, attempt.answers, session.elements)
                  : '';
              const studentMarks =
                lecturerAnnotations.length > 0 && writtenAnswerText
                  ? buildLiveElementScriptMarks(lecturerAnnotations, null, {
                      lecturerReadOnlyStudent: true,
                    })
                  : [];

              return (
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
                    index={session.elements.findIndex((el) => el.id === element.id)}
                    value={attempt.answers[element.id]}
                    readOnly
                    showResults
                    hideExplanation={showAutoExplanation}
                    activityShowIndonesianSubtitle={showSubtitles}
                  />
                  {studentMarks.length > 0 && writtenAnswerText && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[var(--text-ink)] inline-flex items-center gap-1.5">
                          <MessageSquare
                            className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0"
                            aria-hidden="true"
                          />
                          {t('liveClass.results.lecturerHighlightsTitle', {
                            count: studentMarks.length,
                          })}
                        </p>
                        <span className="text-[11px] text-[var(--text-ink-3)]">
                          {t('liveClass.results.lecturerHighlightsHint')}
                        </span>
                      </div>
                      <MarkedAnswerScript
                        embedded
                        readOnly
                        hideSourceLabel
                        text={writtenAnswerText}
                        marks={studentMarks}
                        activeMarkId={activeMarkId}
                        onSelectMark={setActiveMarkId}
                        onAddAnnotation={noopAsync}
                        onUpdateAnnotation={noopAsync}
                        onDeleteAnnotation={noopAsync}
                        onReviewAiFinding={noopAsync}
                        label={element.title}
                      />
                    </div>
                  )}
                  {showAutoExplanation && (
                    <div className="p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] space-y-1 break-words">
                      <p className="font-semibold text-[var(--text-ink)] inline-flex items-center gap-1.5">
                        <Info className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
                        {t('liveClass.results.explanationLabel')}
                      </p>
                      <p className="leading-relaxed">{trimmedExplanation}</p>
                    </div>
                  )}
                </div>
              );
            });
            if (!multi) return <React.Fragment key={group.id}>{blocks}</React.Fragment>;
            return (
              <section
                key={group.id}
                id={`result-act-${group.id}`}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-semibold text-[var(--text-ink)]">
                    {t('liveClass.results.activityHeader', {
                      index: group.index + 1,
                      title: group.title,
                    })}
                  </h3>
                  {hasGradable && (
                    <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
                      {awaiting > 0
                        ? t('liveClass.results.activitySubtotalAwaiting', {
                            score: earned,
                            total: max,
                            awaiting,
                          })
                        : t('liveClass.results.activitySubtotal', { score: earned, total: max })}
                    </span>
                  )}
                </div>
                <div className="space-y-4">{blocks}</div>
              </section>
            );
          })}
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
          {matchingLesson && onOpenLesson && (
            <button
              type="button"
              onClick={() => onOpenLesson(matchingLesson.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              {t('liveClass.results.reviewWeekMaterial', { week: matchingLesson.week })}
            </button>
          )}
          <button
            type="button"
            onClick={onGoToMaterials}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            {t('liveClass.results.goToMaterials')}
          </button>
          <button
            type="button"
            onClick={onBackToSchedule}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white whitespace-nowrap"
          >
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            {t('liveClass.results.goToSchedule')}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
};

