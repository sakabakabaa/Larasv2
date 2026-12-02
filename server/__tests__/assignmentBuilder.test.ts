import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRubricCriterion,
  checkAssignmentPublishIssues,
  computeElementsTotalPoints,
  computeRubricTotalPoints,
  defaultAssignmentDueDate,
  deriveAssignmentBriefFromElements,
  normalizeRubricSignature,
  resolveRubricMaxPointsCommit,
  shouldSyncRubricDraft,
  validateRubricPayload,
} from '../../src/shared/assignmentBuilder.ts';
import { groupIntoActivities } from '../../src/shared/activities.ts';
import {
  countInteractiveProgress,
  getRequiredInteractiveElements,
  scoreInteractiveAssignment,
  validateElementAnswersPayload,
} from '../../src/shared/interactiveAssignment.ts';
import {
  BUILDER_TEMPLATES,
  hydrateAssignmentToElements,
} from '../../src/data/builderCatalog.ts';
import type { ActivityElement, ActivityMeta, Assignment } from '../../src/types/lms.ts';

test('defaultAssignmentDueDate returns +7 days in YYYY-MM-DD format', () => {
  const base = new Date(2026, 4, 10, 12, 0, 0); // May 10, 2026
  assert.equal(defaultAssignmentDueDate(base), '2026-05-17');
});

test('computeRubricTotalPoints and computeElementsTotalPoints sum valid numeric points only', () => {
  const rubric = [
    buildRubricCriterion({ title: 'Content', maxPoints: 40 }),
    buildRubricCriterion({ title: 'Language', maxPoints: 60 }),
  ];
  assert.equal(computeRubricTotalPoints(rubric), 100);
  assert.equal(computeRubricTotalPoints([]), 0);

  const elements: Pick<ActivityElement, 'points'>[] = [
    { points: 0 },
    { points: 10 },
    { points: 25 },
  ];
  assert.equal(computeElementsTotalPoints(elements), 35);
});

test('deriveAssignmentBriefFromElements preserves explicit brief or extracts from text/passage blocks', () => {
  assert.equal(
    deriveAssignmentBriefFromElements('Explicit brief text', []),
    'Explicit brief text'
  );

  const elements: ActivityElement[] = [
    {
      id: 'el-1',
      type: 'passage',
      title: 'Source Passage',
      instruction: 'Read carefully.',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 5,
      points: 0,
      layoutWidth: 'full',
      passageText: 'Read this primary source about climate policy in Berlin.',
    },
  ];
  assert.equal(
    deriveAssignmentBriefFromElements('   ', elements),
    'Read this primary source about climate policy in Berlin.'
  );
});

test('checkAssignmentPublishIssues catches missing metadata, missing answerable blocks, objective keys, and rubric mismatch', () => {
  const emptyReport = checkAssignmentPublishIssues({
    title: '  ',
    points: 0,
    elements: [],
    activities: [],
    rubric: [],
  });
  const codes = new Set(emptyReport.mustFix.map((m) => m.code));
  assert.ok(codes.has('assignmentTitleMissing'));
  assert.ok(codes.has('assignmentPointsInvalid'));
  assert.ok(codes.has('assignmentNoAnswerableBlock'));

  const badObjectiveElements: ActivityElement[] = [
    {
      id: 'g1',
      type: 'gap_fill',
      title: 'Gap Block',
      instruction: 'Fill blanks',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 3,
      points: 10,
      layoutWidth: 'full',
      gapTemplate: 'Ich ___ Deutsch.',
      gapAnswers: [''],
    },
    {
      id: 'p1',
      type: 'pair_match',
      title: 'Pair Block',
      instruction: 'Match',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 3,
      points: 10,
      layoutWidth: 'full',
      pairs: [{ left: 'der Hund', right: '' }],
    },
    {
      id: 's1',
      type: 'sort_list',
      title: 'Sort Block',
      instruction: 'Order',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 3,
      points: 10,
      layoutWidth: 'full',
      sortItems: ['Only one item'],
    },
  ];

  const badReport = checkAssignmentPublishIssues({
    title: 'Quiz 1',
    points: 100,
    elements: badObjectiveElements,
    rubric: [buildRubricCriterion({ title: 'Accuracy', maxPoints: 50 })],
  });
  const badCodes = new Set(badReport.mustFix.map((m) => m.code));
  assert.ok(badCodes.has('gapFillKeyMissing'));
  assert.ok(badCodes.has('pairMatchKeyMissing'));
  assert.ok(badCodes.has('sortListItemsMissing'));
  assert.ok(badCodes.has('rubricSumMismatch'));
});

test('checkAssignmentPublishIssues passes valid multi-part two-section writing task and preserves flat interactive scoring', () => {
  const activities: ActivityMeta[] = [
    { id: 'act-1', title: 'Part 1: Information Gathering' },
    { id: 'act-2', title: 'Part 2: Textproduktion' },
  ];
  const elements: ActivityElement[] = [
    {
      id: 'el-mcq',
      activityId: 'act-1',
      type: 'mcq',
      title: 'Check fact',
      instruction: 'Choose the right option.',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 2,
      points: 20,
      layoutWidth: 'full',
      options: ['A', 'B'],
      correctOptionIndex: 1,
    },
    {
      id: 'el-write',
      activityId: 'act-2',
      type: 'writing',
      title: 'Textproduktion',
      instruction: 'Write your essay.',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 15,
      points: 80,
      layoutWidth: 'full',
      minWords: 100,
    },
  ];
  const rubric = [
    buildRubricCriterion({ title: 'Content', maxPoints: 60 }),
    buildRubricCriterion({ title: 'Language', maxPoints: 40 }),
  ];

  const report = checkAssignmentPublishIssues({
    title: 'TP Aufgabe 1',
    points: 100,
    elements,
    activities,
    rubric,
  });
  assert.deepEqual(report.mustFix, []);

  const sections = groupIntoActivities(elements, activities, { legacy: 'single' });
  assert.equal(sections.length, 2);
  assert.equal(sections[0].title, 'Part 1: Information Gathering');
  assert.equal(sections[1].title, 'Part 2: Textproduktion');

  const scored = scoreInteractiveAssignment(elements, {
    'el-mcq': 1,
    'el-write': 'Eine strukturierte Antwort auf Deutsch.',
  });
  assert.equal(scored.autoScore, 20);
  assert.equal(scored.autoMaxPoints, 20);
  assert.equal(scored.hasOpenEnded, true);
});

test('validateRubricPayload accepts valid criteria and rejects invalid shapes', () => {
  const ok = validateRubricPayload([
    { title: 'Clarity', maxPoints: 40 },
    { title: 'Depth', maxPoints: 60 },
  ]);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.rubric.length, 2);
    assert.equal(computeRubricTotalPoints(ok.rubric), 100);
  }

  assert.equal(validateRubricPayload('not-array').ok, false);
  assert.equal(validateRubricPayload([{ title: '', maxPoints: 10 }]).ok, false);
  assert.equal(validateRubricPayload([{ title: 'Zero', maxPoints: 0 }]).ok, false);
});

test('hydrateAssignmentToElements returns empty canvas for blank unpublished drafts', () => {
  const baseDraft: Assignment = {
    id: 'asg-draft-1',
    courseId: 'c1',
    title: 'Untitled Assignment',
    category: 'Assignments',
    dueDate: '2026-12-20',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 2,
    publicToken: 'tk-1',
    published: false,
    brief: '',
    instructions: [],
    rubric: [buildRubricCriterion({ title: 'Overall Quality & Accuracy', maxPoints: 100 })],
    attachments: [],
    elements: [],
  };

  assert.deepEqual(hydrateAssignmentToElements(baseDraft), []);
  assert.deepEqual(
    hydrateAssignmentToElements({
      ...baseDraft,
      instructions: ['Hand in your response before the deadline.'],
    }),
    []
  );
  // Published assignment without elements still hydrates legacy brief + writing blocks
  assert.equal(
    hydrateAssignmentToElements({ ...baseDraft, published: true }).length,
    2
  );
});

test('tpl-auto-quiz clears default rubric and tpl-blank-assignment syncs rubric to defaultPoints', () => {
  const autoQuiz = BUILDER_TEMPLATES.find((t) => t.id === 'tpl-auto-quiz');
  assert.ok(autoQuiz);
  assert.deepEqual(autoQuiz.defaultRubric, []);
  const quizElements = autoQuiz.build();
  const quizReport = checkAssignmentPublishIssues({
    title: 'Quick Quiz',
    points: autoQuiz.defaultPoints ?? 30,
    elements: quizElements,
    rubric: autoQuiz.defaultRubric.map((r) => buildRubricCriterion(r)),
  });
  assert.deepEqual(quizReport.mustFix, []);

  const blankTpl = BUILDER_TEMPLATES.find((t) => t.id === 'tpl-blank-assignment');
  assert.ok(blankTpl);
  assert.ok(Array.isArray(blankTpl.defaultRubric) && blankTpl.defaultRubric.length > 0);
  const blankRubric = blankTpl.defaultRubric.map((r) => buildRubricCriterion(r));
  assert.equal(computeRubricTotalPoints(blankRubric), blankTpl.defaultPoints);
  const blankReport = checkAssignmentPublishIssues({
    title: 'Blank Task',
    points: blankTpl.defaultPoints ?? 100,
    elements: blankTpl.build(),
    rubric: blankRubric,
  });
  assert.deepEqual(blankReport.mustFix, []);
});

test('tpl-two-part-writing treats 0-pt Source Text passage as read-only and requires only Q1+Q2', () => {
  const tpTpl = BUILDER_TEMPLATES.find((t) => t.id === 'tpl-two-part-writing');
  assert.ok(tpTpl);
  const elements = tpTpl.build();
  assert.equal(elements.length, 3);
  assert.equal(elements[0].type, 'passage');
  assert.equal(elements[0].points, 0);

  const required = getRequiredInteractiveElements(elements);
  assert.equal(required.length, 2);
  assert.equal(required[0].questionNumber, 1);
  assert.equal(required[0].element.type, 'short_answer');
  assert.equal(required[1].questionNumber, 2);
  assert.equal(required[1].element.type, 'writing');

  const answers = {
    [elements[1].id]: 'Drei Hauptpunkte aus dem Quellentext.',
    [elements[2].id]: 'Mein vollständiger Aufsatz für Textproduktion.',
  };
  const progress = countInteractiveProgress(elements, answers);
  assert.equal(progress.total, 2);
  assert.equal(progress.answered, 2);
  assert.deepEqual(progress.missing, []);

  const validSubmit = validateElementAnswersPayload(elements, answers, {
    requireAllRequired: true,
  });
  assert.equal(validSubmit.ok, true);

  const rejectPassageAnswer = validateElementAnswersPayload(
    elements,
    { ...answers, [elements[0].id]: 'Should not be accepted' },
    { requireAllRequired: true }
  );
  assert.equal(rejectPassageAnswer.ok, false);
  if (!rejectPassageAnswer.ok) {
    assert.equal(rejectPassageAnswer.code, 'invalid_answer_type');
  }

  const scored = scoreInteractiveAssignment(elements, answers, 100);
  assert.equal(scored.perElement[elements[0].id].needsLecturerGrading, false);
  assert.equal(scored.perElement[elements[1].id].needsLecturerGrading, true);
  assert.equal(scored.perElement[elements[2].id].needsLecturerGrading, true);
  assert.equal(scored.openEndedMaxPoints, 100);

  // Positive-point passage remains answerable & open-ended
  const gradedPassageElements = [
    { ...elements[0], points: 10 },
    elements[1],
    elements[2],
  ];
  assert.equal(getRequiredInteractiveElements(gradedPassageElements).length, 3);
  const gradedPassageScored = scoreInteractiveAssignment(gradedPassageElements, {
    ...answers,
    [elements[0].id]: 'Comprehension response.',
  });
  assert.equal(gradedPassageScored.perElement[elements[0].id].needsLecturerGrading, true);
  assert.equal(gradedPassageScored.openEndedMaxPoints, 110);
});

test('rubric draft sync guard prevents rapid-edit clobbering while allowing assignment switches and template applies', () => {
  const initial = [
    buildRubricCriterion({ id: 'r1', title: 'Task Fulfillment', maxPoints: 40 }),
    buildRubricCriterion({ id: 'r2', title: 'Structure', maxPoints: 30 }),
  ];
  const afterEdit1 = [
    { ...initial[0], title: 'Task Fulfillment Updated' },
    initial[1],
  ];
  const afterEdit2 = [
    afterEdit1[0],
    { ...initial[1], title: 'Structure Updated' },
  ];

  // User edited r1, blurred into r2 and started typing r2 while PATCH #1 resolved with afterEdit1
  assert.equal(
    shouldSyncRubricDraft({
      assignmentChanged: false,
      isRubricFocused: true,
      pendingCommits: 0,
      isDirty: true,
      incomingSignature: normalizeRubricSignature(afterEdit1),
      draftSignature: normalizeRubricSignature(afterEdit2),
      prevPropSignature: normalizeRubricSignature(initial),
    }),
    false
  );

  // Focus left rubric, PATCH #1 resolved while PATCH #2 is still in flight (pendingCommits > 0)
  assert.equal(
    shouldSyncRubricDraft({
      assignmentChanged: false,
      isRubricFocused: false,
      pendingCommits: 1,
      isDirty: true,
      incomingSignature: normalizeRubricSignature(afterEdit1),
      draftSignature: normalizeRubricSignature(afterEdit2),
      prevPropSignature: normalizeRubricSignature(initial),
    }),
    false
  );

  // External change (e.g. Apply Template) while not focused and no pending commits syncs cleanly
  const templateRubric = [buildRubricCriterion({ id: 'r-tpl', title: 'Accuracy', maxPoints: 100 })];
  assert.equal(
    shouldSyncRubricDraft({
      assignmentChanged: false,
      isRubricFocused: false,
      pendingCommits: 0,
      isDirty: true,
      incomingSignature: normalizeRubricSignature(templateRubric),
      draftSignature: normalizeRubricSignature(afterEdit2),
      prevPropSignature: normalizeRubricSignature(afterEdit1),
    }),
    true
  );

  // Switching assignment always resets draft even if focused
  assert.equal(
    shouldSyncRubricDraft({
      assignmentChanged: true,
      isRubricFocused: true,
      pendingCommits: 1,
      isDirty: true,
      incomingSignature: normalizeRubricSignature(templateRubric),
      draftSignature: normalizeRubricSignature(afterEdit2),
      prevPropSignature: normalizeRubricSignature(initial),
    }),
    true
  );

  // maxPoints blur normalization restores fallback on empty/invalid and clamps bounds
  assert.deepEqual(resolveRubricMaxPointsCommit('', 40), { maxPoints: 40, display: '40' });
  assert.deepEqual(resolveRubricMaxPointsCommit('0', 40), { maxPoints: 1, display: '1' });
  assert.deepEqual(resolveRubricMaxPointsCommit('55.6', 40), { maxPoints: 56, display: '56' });
  assert.deepEqual(resolveRubricMaxPointsCommit('15000', 40), { maxPoints: 10000, display: '10000' });
});
