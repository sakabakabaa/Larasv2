import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ActivityElement, ActivityMeta, Assignment, Submission } from '../../types/lms';
import { buildInteractiveSubmissionPlainText } from '../interactiveAssignment';
import {
  isAnnotationQuoteInSubmission,
  mergeDraftPreservingLecturerDecisions,
  validateAndSanitizeAiDraft,
  validateAnnotationInput,
} from '../gradingRules';
import {
  buildAiGradingExport,
  getVerbatimSubmissionText,
  validateResult,
} from '../aiGradingImport';
import { listRevisionRounds } from '../submissionRevisions';

const activities: ActivityMeta[] = [
  { id: 'part-1', title: 'Part 1: Paper Details', plannedMinutes: 10 },
  { id: 'part-2', title: 'Part 2: Textproduktion', plannedMinutes: 30 },
];

const elements: ActivityElement[] = [
  {
    id: 'el-title',
    type: 'short_answer',
    title: 'Paper Title',
    instruction: 'Enter the paper title',
    instructionDe: '',
    showGerman: false,
    points: 10,
    activityId: 'part-1',
  },
  {
    id: 'el-tp',
    type: 'writing',
    title: 'Zusammenfassung',
    instruction: 'Write your summary',
    instructionDe: '',
    showGerman: false,
    points: 90,
    activityId: 'part-2',
  },
];

const sampleAssignment: Assignment = {
  id: 'asg-tp',
  courseId: 'c-1',
  title: 'TP 3: Medienkonsum',
  category: 'Essays',
  brief: 'Gather paper details and write your Textproduktion.',
  instructions: [],
  dueDate: '2026-12-20',
  dueTime: '23:59',
  points: 100,
  allowedAttempts: 1,
  publicToken: 'tok-tp-3',
  published: true,
  attachments: [],
  rubric: [
    {
      id: 'crit-1',
      title: 'Inhalt & Struktur',
      maxPoints: 100,
      levels: [],
    },
  ],
  elements,
  activities,
};

describe('buildInteractiveSubmissionPlainText with activities', () => {
  it('preserves flat format when activities are omitted or empty', () => {
    const out = buildInteractiveSubmissionPlainText(elements, {
      'el-title': 'Digitale Medien im Alltag',
      'el-tp': 'Viele junge Menschen nutzen Smartphones.',
    });
    assert.equal(
      out,
      'Q1. Paper Title\nDigitale Medien im Alltag\n\nQ2. Zusammenfassung\nViele junge Menschen nutzen Smartphones.'
    );
  });

  it('includes section headers when activities are provided', () => {
    const out = buildInteractiveSubmissionPlainText(
      elements,
      {
        'el-title': 'Digitale Medien im Alltag',
        'el-tp': 'Viele junge Menschen nutzen Smartphones.',
      },
      activities
    );
    assert.equal(
      out,
      '=== Part 1: Paper Details ===\n\nQ1. Paper Title\nDigitale Medien im Alltag\n\n=== Part 2: Textproduktion ===\n\nQ2. Zusammenfassung\nViele junge Menschen nutzen Smartphones.'
    );
  });
});

describe('elementAnswers quote validation across gradingRules', () => {
  const answers = {
    'el-title': 'Digitale Medien im Alltag',
    'el-tp': 'Viele junge Menschen nutzen Smartphones jeden Tag.',
  };

  it('accepts exact quotes inside elementAnswers when textResponse is null', () => {
    assert.equal(
      isAnnotationQuoteInSubmission('nutzen Smartphones', {
        textResponse: null,
        attachmentText: null,
        elementAnswers: answers,
      }),
      true
    );

    const annCheck = validateAnnotationInput({
      quote: 'nutzen Smartphones',
      comment: 'Gute Wortwahl.',
      severity: 'positive',
      requireQuoteAndComment: true,
      textResponse: null,
      attachmentText: null,
      elementAnswers: answers,
    });
    assert.equal(annCheck.ok, true);

    const draftCheck = validateAndSanitizeAiDraft({
      raw: {
        suggestedScore: 84,
        summaryFeedback: 'Solide Arbeit.',
        findings: [
          {
            quote: 'nutzen Smartphones',
            comment: 'Klar formuliert.',
            severity: 'positive',
          },
        ],
      },
      maxPoints: 100,
      rubric: sampleAssignment.rubric,
      textResponse: null,
      attachmentText: null,
      elementAnswers: answers,
    });
    assert.equal(draftCheck.ok, true);
    if (draftCheck.ok) {
      assert.equal(draftCheck.draft.findings?.length, 1);
    }

    const merged = mergeDraftPreservingLecturerDecisions(
      {
        generatedAt: '2026-12-01T10:00:00Z',
        generatedForRevision: 1,
        summaryFeedback: 'Old',
        strengths: [],
        improvements: [],
        annotations: [],
        findings: [
          {
            id: 'f1',
            criterionId: null,
            quote: 'nutzen Smartphones',
            comment: 'Keep me',
            severity: 'positive',
            status: 'approved',
          },
        ],
        approved: true,
        missedErrors: [],
      },
      {
        generatedAt: '2026-12-01T11:00:00Z',
        generatedForRevision: 1,
        summaryFeedback: 'New',
        strengths: [],
        improvements: [],
        annotations: [],
        findings: [],
        approved: true,
        missedErrors: [],
      },
      { textResponse: null, attachmentText: null, elementAnswers: answers }
    );
    assert.equal(merged.findings?.length, 1);
  });
});

describe('External AI Export/Import & Revision History with elementAnswers', () => {
  const legacyInteractiveSub: Submission = {
    id: 'sub-legacy-1',
    assignmentId: sampleAssignment.id,
    courseId: sampleAssignment.courseId,
    studentId: 'stu-1',
    status: 'submitted',
    submittedAt: '2026-12-01T10:00:00Z',
    submissionMode: 'typed',
    textResponse: undefined,
    elementAnswers: {
      'el-title': 'Digitale Medien',
      'el-tp': 'Ich lese jeden Tag aktuelle Nachrichten online.',
    },
    revisions: [
      {
        version: 1,
        submittedAt: '2026-12-01T10:00:00Z',
        mode: 'typed',
        elementAnswers: {
          'el-title': 'Digitale Medien',
          'el-tp': 'Ich lese jeden Tag Nachrichten online.',
        },
        grade: {
          score: 78,
          feedback: 'Bitte Artikel korrigieren.',
          annotations: [
            {
              id: 'ann-1',
              quote: 'Nachrichten online',
              comment: 'Gut!',
              severity: 'positive',
              author: 'Lecturer',
              createdAt: '2026-12-01T11:00:00Z',
            },
          ],
          released: true,
        },
      },
      {
        version: 2,
        submittedAt: '2026-12-02T10:00:00Z',
        mode: 'typed',
        elementAnswers: {
          'el-title': 'Digitale Medien',
          'el-tp': 'Ich lese jeden Tag aktuelle Nachrichten online.',
        },
      },
    ],
    annotations: [],
    released: false,
  };

  it('exports interactive submissions with part headers even when textResponse is missing', () => {
    const verbatim = getVerbatimSubmissionText(legacyInteractiveSub, sampleAssignment);
    assert.ok(verbatim?.includes('=== Part 1: Paper Details ==='));
    assert.ok(verbatim?.includes('=== Part 2: Textproduktion ==='));

    const exported = buildAiGradingExport({
      assignment: sampleAssignment,
      submissions: [legacyInteractiveSub],
    });
    assert.equal(exported.summary.eligibleCount, 1);
    assert.equal(exported.summary.skipped.empty, 0);
  });

  it('validates imported quotes against elementAnswers when textResponse is absent', () => {
    const validated = validateResult(
      {
        submissionId: legacyInteractiveSub.id,
        rubricScores: { 'crit-1': 88 },
        score: 88,
        feedback: 'Sehr gut ueberarbeitet.',
        annotations: [
          {
            quote: 'Nachrichten online',
            comment: 'Passende Formulierung.',
            severity: 'positive',
          },
        ],
        confidence: null,
        flags: [],
      },
      legacyInteractiveSub,
      sampleAssignment.rubric,
      { maxPoints: 100, skipExistingGraded: true, assignment: sampleAssignment }
    );
    assert.equal(validated.errors.length, 0);
    assert.equal(validated.annotationCounts.ok, 1);
    assert.equal(validated.annotations[0]?.sourceField, 'elementAnswers');
  });

  it('populates round text from elementAnswers in listRevisionRounds', () => {
    const rounds = listRevisionRounds(legacyInteractiveSub, sampleAssignment);
    assert.equal(rounds.length, 2);
    assert.ok(rounds[0].text.includes('=== Part 2: Textproduktion ==='));
    assert.ok(rounds[0].text.includes('Ich lese jeden Tag Nachrichten online.'));
    assert.equal(rounds[0].score, 78);
    assert.ok(rounds[1].text.includes('aktuelle Nachrichten online'));
  });
});
