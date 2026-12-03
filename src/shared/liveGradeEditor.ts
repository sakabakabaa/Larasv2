import type { LiveStudentAttempt } from '../types/lms';
import { validateNumericScore } from './gradingRules';

export interface LiveGradeDraft {
  score: string;
  feedback: string;
}

export function getLiveGradeDraft(attempt?: LiveStudentAttempt, quickScoreMax?: number): LiveGradeDraft {
  return {
    score: attempt?.score?.toString() ?? (quickScoreMax === undefined ? '' : String(Math.round(quickScoreMax * 0.85))),
    feedback: attempt?.feedback ?? '',
  };
}

export function parseLiveGradeScore(value: string, maxPoints: number): number | null {
  if (!value.trim()) return null;
  const score = Number(value);
  return validateNumericScore(score, maxPoints).ok ? score : null;
}
