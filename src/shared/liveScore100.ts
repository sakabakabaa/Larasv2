import type { ActivityElement, ActivityMeta, LiveClassSession, LiveStudentAttempt } from '../types/lms';
import { buildLiveAnswerCards, type LiveAnswerCard } from './liveAnswerCards';
import { computeOpenEndedElementScores, evaluateSingleElement, isAttemptLecturerGraded } from './liveClassHelpers';
import { scoreLiveAnswers } from './liveScoring';

/**
 * `live_attempts.score` is always 0-100, whatever the session's element points add up to. The gradebook, the
 * grading studio and exports read it on that scale. Element points only set each element's weight.
 */
export const LIVE_SCORE_MAX = 100;

/** Point-bearing answers that only a person can score. Polls are participation, so they never wait for one. */
export function manualScoringCards(cards: readonly LiveAnswerCard[]): LiveAnswerCard[] {
  return cards.filter((card) => !card.isKeyed && card.type !== 'likert_poll' && card.possible > 0);
}

/** The 0-100 score to store on submit, or null when a lecturer has to grade the attempt. */
export function autoLiveScore100(
  elements: ActivityElement[],
  activities: ActivityMeta[] | undefined,
  answers: Record<string, unknown>
): number | null {
  const cards = buildLiveAnswerCards(elements, activities, answers);
  if (manualScoringCards(cards.manualCards).length > 0) return null;
  if (cards.keyedCards.length > 0) return cards.autoSummary.scaledScore100;

  const polls = elements.filter((el) => el.type === 'likert_poll' && el.points > 0);
  const pollPoints = polls.reduce((sum, el) => sum + el.points, 0);
  return pollPoints > 0 ? Math.round((LIVE_SCORE_MAX * scoreLiveAnswers(polls, answers)) / pollPoints) : null;
}

/** The score shown to a student. While written work waits for the lecturer it counts only auto-graded points. */
export function liveHeadlineScore(
  elements: LiveClassSession['elements'],
  attempt: LiveStudentAttempt
): { score: number; max: number; provisional: boolean } {
  const lecturerGraded = isAttemptLecturerGraded(attempt);
  const openScores = computeOpenEndedElementScores(elements, attempt);
  const results = elements.map((el) =>
    evaluateSingleElement(el, attempt.answers[el.id], { lecturerGraded, openEndedScore: openScores[el.id] })
  );
  const provisional = !lecturerGraded && results.some((r) => r.awaitingGrading);
  if (!provisional && typeof attempt.score === 'number') {
    return { score: attempt.score, max: LIVE_SCORE_MAX, provisional };
  }
  return {
    score: results.reduce((sum, r) => sum + r.earned, 0),
    max: elements.reduce((sum, el) => sum + el.points, 0),
    provisional,
  };
}
