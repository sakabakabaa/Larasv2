import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActivityElement, ActivityMeta, LiveClassSession, StudentProfile } from '../../src/types/lms.ts';
import {
  countActivitiesProgress,
  groupIntoActivities,
  isActivityDone,
  lessonStepStorageKey,
  normalizeActivitiesMeta,
  normalizeElementActivityIds,
  readSavedLessonStep,
  shouldShowLessonStepper,
  validateActivities,
  writeSavedLessonStep,
} from '../../src/shared/activities.ts';
import {
  buildLiveClassCsv,
  computeGroupedPerActivityStats,
} from '../../src/shared/liveClassHelpers.ts';
import { checkPublishIssues } from '../../src/shared/publishIssues.ts';

const el = (id: string, type: ActivityElement['type'], extra: Partial<ActivityElement> = {}): ActivityElement => ({
  id,
  type,
  title: `Title ${id}`,
  instruction: '',
  instructionDe: '',
  showGerman: true,
  points: type === 'text' ? 0 : 10,
  ...extra,
});

const mcq = (id: string, extra: Partial<ActivityElement> = {}) =>
  el(id, 'mcq', { options: ['a', 'b'], correctOptionIndex: 0, ...extra });

test('legacy per-element mode keeps one element per activity (live classes)', () => {
  const groups = groupIntoActivities([el('t', 'text'), mcq('q1'), mcq('q2')], undefined, {
    legacy: 'per-element',
  });
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map((g) => g.id), ['t', 'q1', 'q2']);
  assert.deepEqual(groups.map((g) => g.index), [0, 1, 2]);
  assert.equal(groups[0].required, false);
  assert.equal(groups[1].required, true);
});

test('legacy single mode turns every unassigned element into ONE activity (lessons)', () => {
  const groups = groupIntoActivities([el('t', 'text'), mcq('q1'), mcq('q2')], undefined, { legacy: 'single' });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].elements.length, 3);
  assert.equal(shouldShowLessonStepper(groups), false);
});

test('grouping follows activityId in order of first appearance and preserves element order', () => {
  const meta: ActivityMeta[] = [
    { id: 'b', title: 'Second' },
    { id: 'a', title: 'First', titleDe: 'Erste', plannedMinutes: 7 },
  ];
  const elements = [
    mcq('q1', { activityId: 'a', plannedMinutes: 1 }),
    mcq('q2', { activityId: 'b', plannedMinutes: 2 }),
    mcq('q3', { activityId: 'a', plannedMinutes: 4 }),
  ];
  const groups = groupIntoActivities(elements, meta, { legacy: 'per-element' });
  assert.deepEqual(groups.map((g) => g.id), ['a', 'b']);
  assert.deepEqual(groups[0].elements.map((e) => e.id), ['q1', 'q3']);
  assert.equal(groups[0].title, 'First');
  assert.equal(groups[0].titleDe, 'Erste');
  assert.equal(groups[0].points, 20);
  assert.equal(groups[0].plannedMinutes, 7, 'meta plannedMinutes wins');
  assert.equal(groups[1].plannedMinutes, 2, 'falls back to the sum of element minutes');
});

test('activity title falls back to the first element title; required if any element is required', () => {
  const groups = groupIntoActivities(
    [el('t', 'text', { activityId: 'x', title: 'Read me' }), mcq('q', { activityId: 'x' })],
    [{ id: 'x', title: '   ' }],
    { legacy: 'per-element' }
  );
  assert.equal(groups[0].title, 'Read me');
  assert.equal(groups[0].required, true);
});

test('an activity is done when all required elements are answered; material-only needs a visit', () => {
  const elements = [
    el('t', 'text', { activityId: 'a' }),
    mcq('q1', { activityId: 'a' }),
    mcq('q2', { activityId: 'a' }),
    el('t2', 'text', { activityId: 'b' }),
  ];
  const groups = groupIntoActivities(elements, [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], {
    legacy: 'per-element',
  });
  assert.equal(isActivityDone(groups[0], { q1: 0 }), false);
  assert.equal(isActivityDone(groups[0], { q1: 0, q2: 1 }), true);
  assert.equal(isActivityDone(groups[1], {}), false);
  assert.equal(isActivityDone(groups[1], {}, new Set(['t2'])), true);

  const progress = countActivitiesProgress(groups, { q1: 0, q2: 1 });
  assert.equal(progress.totalActivities, 2);
  assert.equal(progress.totalRequiredActivities, 1);
  assert.equal(progress.doneRequiredActivities, 1);
  assert.equal(progress.remainingRequiredActivities, 0);
  assert.equal(progress.byActivityId.a.totalRequiredElements, 2);
});

test('validateActivities accepts consistent data and rejects bad references', () => {
  const ok = validateActivities(
    [mcq('q1', { activityId: 'a' })],
    [{ id: 'a', title: 'A' }]
  );
  assert.equal(ok.ok, true);

  assert.equal(validateActivities([mcq('q1')], undefined).ok, true, 'legacy data without activities is valid');
  assert.equal(validateActivities([mcq('q1', { activityId: 'ghost' })], [{ id: 'a', title: 'A' }]).ok, false);
  assert.equal(validateActivities([mcq('q1', { activityId: 'a' })], undefined).ok, false);
  assert.equal(
    validateActivities([mcq('q1', { activityId: 'a' })], [{ id: 'a', title: 'A' }, { id: 'a', title: 'B' }]).ok,
    false,
    'duplicate ids'
  );
  assert.equal(validateActivities([], 'nope').ok, false);
  assert.equal(validateActivities([], [{ id: 'a', title: 'x'.repeat(501) }]).ok, false);
  const tooMany = Array.from({ length: 101 }, (_, i) => ({ id: `a${i}`, title: 'x' }));
  assert.equal(validateActivities([], tooMany).ok, false);

  const empty = validateActivities([mcq('q1', { activityId: 'a' })], [
    { id: 'a', title: 'A' },
    { id: 'b', title: '' },
  ]);
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.emptyActivityIds, ['b']);
  assert.deepEqual(empty.blankTitleActivityIds, ['b']);
  assert.equal(
    validateActivities([mcq('q1', { activityId: 'a' })], [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], {
      allowEmptyActivities: false,
    }).ok,
    false
  );
});

test('normalize helpers trim ids/titles and drop blank activityIds', () => {
  assert.deepEqual(
    normalizeActivitiesMeta([{ id: ' a ', title: ' Hi ', titleDe: '  ', plannedMinutes: 3 }]),
    [{ id: 'a', title: 'Hi', plannedMinutes: 3 }]
  );
  const [first, second] = normalizeElementActivityIds([
    mcq('q1', { activityId: '  a ' }),
    mcq('q2', { activityId: '   ' }),
  ]);
  assert.equal(first.activityId, 'a');
  assert.equal('activityId' in second, false);
});

test('checkPublishIssues flags empty activities as must-fix and blank titles as warnings', () => {
  const issues = checkPublishIssues(
    [mcq('q1', { activityId: 'a' }) as never],
    [
      { id: 'a', title: 'A' },
      { id: 'b', title: '' },
    ]
  );
  assert.ok(issues.mustFix.some((i) => i.code === 'activityEmpty' && i.elementId === 'b'));
  assert.ok(issues.warnings.some((i) => i.code === 'activityTitleMissing' && i.elementId === 'b'));
  assert.ok(!issues.mustFix.some((i) => i.elementId === 'a'));
});

test('remembered lesson step is clamped, scoped per viewer and tolerant of broken storage', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  assert.equal(readSavedLessonStep(storage, 'les-1', 4, 'u1'), 0);
  writeSavedLessonStep(storage, 'les-1', 2, 'u1');
  assert.equal(readSavedLessonStep(storage, 'les-1', 4, 'u1'), 2);
  assert.equal(readSavedLessonStep(storage, 'les-1', 4, 'u2'), 0, 'per viewer');
  assert.equal(readSavedLessonStep(storage, 'les-1', 2, 'u1'), 1, 'clamped to last step');
  assert.equal(readSavedLessonStep(storage, 'les-1', 1, 'u1'), 0, 'single step never resumes');
  assert.notEqual(lessonStepStorageKey('a', 'u'), lessonStepStorageKey('b', 'u'));
  const throwing = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(readSavedLessonStep(throwing, 'les-1', 4), 0);
  assert.doesNotThrow(() => writeSavedLessonStep(throwing, 'les-1', 1));
});

const students = (n: number): StudentProfile[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    nim: `N${i}`,
    name: `Student ${i}`,
    initials: `S${i}`,
  })) as unknown as StudentProfile[];

const attempt = (studentId: string, answers: Record<string, unknown>) => ({
  studentId,
  checkedInAt: '2026-11-28T01:00:00.000Z',
  lastSavedAt: '2026-11-28T01:05:00.000Z',
  answers,
});

test('grouped per-activity stats: legacy sessions behave 1:1, grouped sessions aggregate per activity', () => {
  const legacyElements = [mcq('q1'), mcq('q2')];
  const attempts = {
    s0: attempt('s0', { q1: 0, q2: 1 }),
    s1: attempt('s1', { q1: 0 }),
  };
  const legacy = computeGroupedPerActivityStats(legacyElements, undefined, attempts, 2);
  assert.equal(legacy.length, 2);
  assert.equal(legacy[0].completedCount, 2);
  assert.equal(legacy[1].completedCount, 1);
  assert.equal(legacy[0].elementRows.length, 1);

  const grouped = computeGroupedPerActivityStats(
    [mcq('q1', { activityId: 'a' }), mcq('q2', { activityId: 'a' })],
    [{ id: 'a', title: 'Both' }],
    attempts,
    2
  );
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].completedCount, 1, 'only s0 answered every required element');
  assert.equal(grouped[0].elementRows.length, 2);
  assert.equal(grouped[0].maxPoints, 20);
  // s0 scored 10 (q1 correct, q2 wrong), s1 scored 10 -> average 10
  assert.equal(grouped[0].averageScore, 10);
});

test('CSV keeps one column per element, adds an activity column and counts activity progress', () => {
  const session = {
    id: 'sess',
    courseId: 'c',
    title: 'T',
    scheduledDate: '2026-11-28',
    startTime: '08:00',
    status: 'live',
    elements: [mcq('q1', { activityId: 'a' }), mcq('q2', { activityId: 'a' }), mcq('q3', { activityId: 'b' })],
    activities: [
      { id: 'a', title: 'First' },
      { id: 'b', title: 'Second' },
    ],
    attempts: { s0: attempt('s0', { q1: 0, q2: 0, q3: 1 }) },
  } as unknown as LiveClassSession;
  const csv = buildLiveClassCsv({
    session,
    students: students(1),
    startsAt: new Date('2026-11-28T01:00:00.000Z'),
    statusLabels: {
      not_checked_in: 'Not checked in',
      present: 'Present',
      late: 'Late',
      excused: 'Excused',
      absent: 'Absent',
    },
    submissionLabels: { submitted: 'Submitted', saved: 'Saved', notStarted: 'Not started' },
    headers: ['NIM', 'Student', 'Status', 'Check-in', 'Last seen', 'Progress', 'Submission', 'Score'],
    activityHeader: 'Activity',
  });
  const [header, row] = csv.trim().split(/\r?\n/);
  const headerCells = header.split(',');
  assert.ok(headerCells.includes('Activity'));
  assert.ok(headerCells.some((c) => c.includes('Title q1')), 'one column per element');
  assert.ok(headerCells.some((c) => c.includes('Title q3')));
  assert.ok(row.includes('2/2'), 'progress counts activities, not elements');
});
