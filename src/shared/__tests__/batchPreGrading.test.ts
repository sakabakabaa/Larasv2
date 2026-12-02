import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifySubmissionEligibility,
  extractSubmissionTextForPreGrade,
  supportsBatchPreGrade,
} from '../batchPreGrading';
import type { ActivityElement, Submission } from '../../types/lms';

const makeElement = (id: string, type: ActivityElement['type']): ActivityElement => ({
  id,
  type,
  title: id,
  instruction: '',
  instructionDe: '',
  showGerman: false,
  points: 100,
});

const baseSub = (overrides: Partial<Submission> = {}): Submission =>
  ({
    id: 'sub-1',
    assignmentId: 'asg-1',
    courseId: 'c-1',
    studentId: 'stu-1',
    studentName: 'Student',
    status: 'submitted',
    submittedAt: '2026-12-01T10:00:00Z',
    submissionMode: 'text',
    textResponse: 'Mein Zimmer ist hell und ruhig.',
    ...overrides,
  }) as Submission;

describe('supportsBatchPreGrade', () => {
  it('allows classic non-interactive assignments', () => {
    assert.equal(supportsBatchPreGrade({ elements: undefined }), true);
    assert.equal(supportsBatchPreGrade({ elements: [] }), true);
  });

  it('allows builder writing assignments with passive prompt + writing blocks (e.g. TP5)', () => {
    const elements = [makeElement('brief', 'text'), makeElement('write', 'writing')];
    assert.equal(supportsBatchPreGrade({ elements }), true);
  });

  it('allows mixed interactive assignments with Part 1 objective + Part 2 writing, and excludes quiz-only', () => {
    const quizOnly = [makeElement('q1', 'mcq')];
    const mixed = [makeElement('q1', 'mcq'), makeElement('write', 'writing')];
    assert.equal(supportsBatchPreGrade({ elements: quizOnly }), false);
    assert.equal(supportsBatchPreGrade({ elements: mixed }), true);
  });
});

describe('extractSubmissionTextForPreGrade & classifySubmissionEligibility', () => {
  it('extracts full Part 1 + Part 2 context with part headers and avoids duplicating textResponse', () => {
    const activities = [
      { id: 'part-1', title: 'Part 1: Information Gathering', plannedMinutes: 10 },
      { id: 'part-2', title: 'Part 2: Textproduktion', plannedMinutes: 25 },
    ];
    const elements: ActivityElement[] = [
      {
        ...makeElement('q1', 'mcq'),
        title: 'Paper Title Choice',
        activityId: 'part-1',
        options: ['A', 'B'],
        correctOptionIndex: 0,
      },
      {
        ...makeElement('w1', 'writing'),
        title: 'Essay Draft',
        activityId: 'part-2',
      },
    ];
    const expectedText =
      '=== Part 1: Information Gathering ===\n\nQ1. Paper Title Choice\nA. A\n\n=== Part 2: Textproduktion ===\n\nQ2. Essay Draft\nIch wohne in einer kleinen Wohnung.';
    const sub = baseSub({
      textResponse: expectedText,
      elementAnswers: { q1: 0, w1: 'Ich wohne in einer kleinen Wohnung.' },
    });
    assert.equal(extractSubmissionTextForPreGrade(sub, { elements, activities }), expectedText);
    const verdict = classifySubmissionEligibility({ elements, activities, rubric: [] }, sub);
    assert.deepEqual(verdict, {
      eligible: true,
      text: expectedText,
    });
  });

  it('skips auto-graded interactive quiz assignments with interactive_assignment', () => {
    const elements = [makeElement('q1', 'gap_fill')];
    const verdict = classifySubmissionEligibility({ elements, rubric: [] }, baseSub());
    assert.deepEqual(verdict, { eligible: false, reason: 'interactive_assignment' });
  });
});
