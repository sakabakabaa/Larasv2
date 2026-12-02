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

  it('excludes interactive quiz assignments containing auto-graded blocks', () => {
    const quizOnly = [makeElement('q1', 'mcq')];
    const mixed = [makeElement('q1', 'mcq'), makeElement('write', 'writing')];
    assert.equal(supportsBatchPreGrade({ elements: quizOnly }), false);
    assert.equal(supportsBatchPreGrade({ elements: mixed }), false);
  });
});

describe('extractSubmissionTextForPreGrade & classifySubmissionEligibility', () => {
  it('extracts textResponse and writing elementAnswers without duplicates', () => {
    const elements = [makeElement('brief', 'text'), makeElement('w1', 'writing')];
    const sub = baseSub({
      textResponse: '',
      elementAnswers: { w1: 'Ich wohne in einer kleinen Wohnung.' },
    });
    assert.equal(
      extractSubmissionTextForPreGrade(sub, { elements }),
      'Ich wohne in einer kleinen Wohnung.'
    );
    const verdict = classifySubmissionEligibility({ elements, rubric: [] }, sub);
    assert.deepEqual(verdict, {
      eligible: true,
      text: 'Ich wohne in einer kleinen Wohnung.',
    });
  });

  it('skips auto-graded interactive quiz assignments with interactive_assignment', () => {
    const elements = [makeElement('q1', 'gap_fill')];
    const verdict = classifySubmissionEligibility({ elements, rubric: [] }, baseSub());
    assert.deepEqual(verdict, { eligible: false, reason: 'interactive_assignment' });
  });
});
