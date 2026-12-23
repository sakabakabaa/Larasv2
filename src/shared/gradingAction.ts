/** A grading step the AI helper prepared: who it touches and what changes, shown before anything is saved. */
export type GradingActionKind = 'start_ai' | 'accept_ai' | 'save_grades' | 'share' | 'hide' | 'request_revision';

export interface GradingActionRow {
  /** Hand-in the row stands for; for a column without hand-ins, the student. */
  id: string;
  name: string;
  nim: string;
  before: number | null;
  after: number | null;
  feedback?: string;
  rubricScores?: Record<string, number>;
  /** AI suggestion the AI itself was not sure about. */
  uncertain?: boolean;
  /** share: this hand-in cannot be shown yet, for example because rubric points are missing. */
  blocked?: boolean;
  include: boolean;
}

export interface GradingActionPayload {
  kind: GradingActionKind;
  /** Task id, or grade column id for sharing and hiding. */
  targetId: string;
  title: string;
  maxPoints: number;
  sectionId: string | null;
  className: string | null;
  rows: GradingActionRow[];
  /** start_ai: hand-ins the AI will read, those it cannot, and the expected cost. */
  readCount?: number;
  skippedCount?: number;
  costUsd?: number;
  /** save_grades: the task has a rubric these scores do not fill in, so they cannot be shared yet. */
  rubricMissing?: boolean;
  /** request_revision */
  note?: string;
  dueAt?: string | null;
}

/** Starting AI grading only creates suggestions; the grading page is where it is stopped. */
export const canUndoGrading = (kind: GradingActionKind) => kind !== 'start_ai';
