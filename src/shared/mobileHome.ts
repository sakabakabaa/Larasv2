import type { Assignment, Submission } from '../types/lms';
import { countDraftFindings } from './gradingRules';
import { isInteractiveAssignment } from './interactiveAssignment';

/**
 * Pure decision helpers for the mobile Home (below `lg`).
 * No React and no component imports. Callers map countdown phases
 * (`computeHomeLiveCountdown`) to this union; `assignment_deadline` and
 * `none` both map to `'none'`.
 */

export type MobileHomeClassPhase =
  | 'before_checkin'
  | 'checkin_open'
  | 'running'
  | 'ended'
  | 'cancelled'
  | 'none';

export type StudentActionKind =
  | 'join_class'
  | 'view_class'
  | 'hand_in'
  | 'continue_lesson'
  | 'all_done';

export interface PickStudentActionInput {
  classPhase: MobileHomeClassPhase;
  hasDueAssignment: boolean;
  hasNextLesson: boolean;
}

export interface PickStudentActionResult {
  kind: StudentActionKind;
}

export type LecturerActionKind = 'open_class' | 'grade_next' | 'view_courses';

export interface PickLecturerActionInput {
  classPhase: MobileHomeClassPhase;
  gradingCount: number;
}

export interface PickLecturerActionResult {
  kind: LecturerActionKind;
}

/**
 * Student priority: a class that is checking in or running wins (Join class),
 * then a class that has not opened yet (View class, no check-in), then the
 * nearest due assignment, then the next lesson, else all done.
 */
export function pickStudentAction(input: PickStudentActionInput): PickStudentActionResult {
  if (input.classPhase === 'before_checkin') return { kind: 'view_class' };
  if (input.classPhase === 'checkin_open' || input.classPhase === 'running') {
    return { kind: 'join_class' };
  }
  if (input.hasDueAssignment) return { kind: 'hand_in' };
  if (input.hasNextLesson) return { kind: 'continue_lesson' };
  return { kind: 'all_done' };
}

/**
 * Lecturer priority: a live or upcoming-check-in class first, then anything
 * waiting to be graded, else nothing waiting.
 */
export function pickLecturerAction(input: PickLecturerActionInput): PickLecturerActionResult {
  if (
    input.classPhase === 'before_checkin' ||
    input.classPhase === 'checkin_open' ||
    input.classPhase === 'running'
  ) {
    return { kind: 'open_class' };
  }
  if (input.gradingCount > 0) return { kind: 'grade_next' };
  return { kind: 'view_courses' };
}

export type QuickGradeIneligibleReason =
  | 'audio'
  | 'paper_scan'
  | 'interactive'
  | 'pending_findings';

export interface QuickGradeEligibility {
  eligible: boolean;
  reason?: QuickGradeIneligibleReason;
}

export interface QuickGradeEligibilityInput {
  submission: Pick<Submission, 'submissionMode' | 'aiDraft'>;
  assignment: Pick<Assignment, 'elements'>;
}

/**
 * Whether a submission can be graded on the phone quick-grade sheet.
 * Checks run in order; the first failing rule is the reason returned.
 * Audio, paper scans, interactive assignments and pending AI findings stay on
 * the desktop grader. Rubric assignments are allowed: the sheet scores every
 * criterion.
 */
export function getQuickGradeEligibility(
  input: QuickGradeEligibilityInput
): QuickGradeEligibility {
  const { submission, assignment } = input;

  if (submission.submissionMode === 'audio') {
    return { eligible: false, reason: 'audio' };
  }
  if (submission.submissionMode === 'paper_scan') {
    return { eligible: false, reason: 'paper_scan' };
  }
  if (isInteractiveAssignment(assignment)) {
    return { eligible: false, reason: 'interactive' };
  }

  if (countDraftFindings(submission.aiDraft).pending > 0) {
    return { eligible: false, reason: 'pending_findings' };
  }

  return { eligible: true };
}

export interface QuickGradeQueueItem {
  eligible: boolean;
  submittedAt?: string | null;
}

function submittedAtMs(value: string | null | undefined): number {
  if (!value) return Number.POSITIVE_INFINITY;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

/**
 * Returns a new array: eligible items first, then oldest `submittedAt` first.
 * Missing or invalid dates sort last. Stable for equal keys. Input is not mutated.
 */
export function sortQuickGradeQueue<T extends QuickGradeQueueItem>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      if (a.item.eligible !== b.item.eligible) return a.item.eligible ? -1 : 1;
      const diff = submittedAtMs(a.item.submittedAt) - submittedAtMs(b.item.submittedAt);
      if (diff !== 0 && !Number.isNaN(diff)) return diff;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}
