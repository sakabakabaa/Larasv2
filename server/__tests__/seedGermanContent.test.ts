import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_AGENT_TASKS,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_ASSIGNMENTS,
  INITIAL_ATTENDANCE,
  INITIAL_COURSES,
  INITIAL_EXAMS,
  INITIAL_FILES,
  INITIAL_FOLDERS,
  INITIAL_LESSONS,
  INITIAL_LIVE_SESSIONS,
  INITIAL_QA_POSTS,
  INITIAL_RECOMMENDATIONS,
  INITIAL_RELEASE_HISTORY,
  INITIAL_SUBMISSIONS,
  STUDENTS,
  TODAY_ISO,
} from '../../src/data/seedData.ts';
import { isAnnotationQuoteInSubmission } from '../../src/shared/gradingRules.ts';
import { scoreLiveAnswers } from '../../src/shared/liveScoring.ts';

const EXPECTED_IDS = {
  students: ['stu-maya', 'stu-liam', 'stu-sofia', 'stu-noah', 'stu-amara', 'stu-ethan', 'stu-chloe'],
  courses: ['data-101', 'hist-204', 'psyc-215', 'econ-102'],
  exams: ['exam-1', 'exam-2', 'exam-3'],
  attendance: ['att-sess-1', 'att-sess-2'],
  liveSessions: ['live-data-w4', 'live-psyc-w4'],
  lessons: [
    'les-data-1',
    'les-data-2',
    'les-data-3',
    'les-data-4',
    'les-hist-1',
    'les-hist-3',
    'les-psyc-3',
    'les-econ-4',
  ],
  assignments: [
    'asg-data-eda',
    'asg-psyc-lab',
    'asg-hist-partition',
    'asg-econ-tax',
    'asg-data-quiz',
    'asg-hist-trade',
    'asg-econ-choice',
  ],
  submissions: [
    'sub-maya-data-eda',
    'sub-maya-psyc-lab',
    'sub-maya-hist-partition',
    'sub-maya-econ-tax',
    'sub-maya-data-quiz',
    'sub-maya-hist-trade',
    'sub-maya-econ-choice',
    'sub-liam-data-eda',
    'sub-chloe-data-eda',
    'sub-sofia-psyc-lab',
    'sub-noah-hist-partition',
    'sub-amara-econ-tax',
    'sub-sofia-data-eda',
    'sub-amara-data-eda',
    'sub-ethan-data-eda',
  ],
  releaseHistory: ['rel-1', 'rel-2'],
  folders: [
    'fld-data-w1',
    'fld-data-w4',
    'fld-data-w4-ds',
    'fld-data-rubrics',
    'fld-psyc-decks',
    'fld-psyc-labs',
    'fld-hist-arch',
    'fld-econ-psets',
  ],
  files: ['file-1', 'file-4', 'file-5', 'file-6', 'file-7', 'file-2', 'file-8', 'file-3', 'file-9'],
  recommendations: ['rec-1', 'rec-2', 'rec-3'],
  agentTasks: ['task-1', 'task-2'],
  announcements: ['ann-1', 'ann-2', 'ann-3'],
  qaPosts: ['qa-1', 'qa-2'],
} as const;

const BANNED_OLD_DEMO_TERMS = [
  'DATA 101',
  'DATA-101',
  'PSYC 215',
  'PSYC-215',
  'ECON 102',
  'ECON-102',
  'HIST 204',
  'HIST-204',
  'Urban Transit',
  'Consumer Choice',
  'Probability Distributions',
  'Exploratory Data Analysis',
  'Data Science',
  'Cognitive Psychology',
  'Cognitive Psych',
  'Cognitive Science',
  'Microeconomics',
  'Modern World History',
  'Modern History',
  'Linear Regression',
  'Baddeley',
  'Articulatory Suppression',
  '1947 Partition',
  'Gates 204',
  'Sterling 112',
  'Jordan Hall',
  'Landau',
  'Tidy Data',
  'Bootstrap',
  'Anscombe',
  'Meiji',
  'Radcliffe',
  'Lahore',
  'Cobb-Douglas',
  'Poisson',
  'Binomial',
  'Midnight rollover',
  'midnight rollover',
];

test('seedData preserves all snapshot IDs, array lengths, points, and rubric totals', () => {
  assert.equal(TODAY_ISO, '2026-11-25');
  assert.deepEqual(STUDENTS.map((s) => s.id), EXPECTED_IDS.students);
  assert.deepEqual(INITIAL_COURSES.map((c) => c.id), EXPECTED_IDS.courses);
  assert.deepEqual(INITIAL_COURSES.map((c) => c.sections.length), [6, 2, 1, 1]);
  assert.deepEqual(INITIAL_EXAMS.map((e) => e.id), EXPECTED_IDS.exams);
  assert.deepEqual(INITIAL_ATTENDANCE.map((a) => a.id), EXPECTED_IDS.attendance);
  assert.deepEqual(INITIAL_LIVE_SESSIONS.map((l) => l.id), EXPECTED_IDS.liveSessions);
  assert.deepEqual(INITIAL_LESSONS.map((l) => l.id), EXPECTED_IDS.lessons);
  assert.deepEqual(INITIAL_ASSIGNMENTS.map((a) => a.id), EXPECTED_IDS.assignments);
  assert.deepEqual(INITIAL_SUBMISSIONS.map((s) => s.id), EXPECTED_IDS.submissions);
  assert.deepEqual(INITIAL_RELEASE_HISTORY.map((r) => r.id), EXPECTED_IDS.releaseHistory);
  assert.deepEqual(INITIAL_FOLDERS.map((f) => f.id), EXPECTED_IDS.folders);
  assert.deepEqual(INITIAL_FILES.map((f) => f.id), EXPECTED_IDS.files);
  assert.deepEqual(INITIAL_RECOMMENDATIONS.map((r) => r.id), EXPECTED_IDS.recommendations);
  assert.deepEqual(INITIAL_AGENT_TASKS.map((t) => t.id), EXPECTED_IDS.agentTasks);
  assert.deepEqual(INITIAL_ANNOUNCEMENTS.map((a) => a.id), EXPECTED_IDS.announcements);
  assert.deepEqual(INITIAL_QA_POSTS.map((q) => q.id), EXPECTED_IDS.qaPosts);

  const liveData = INITIAL_LIVE_SESSIONS.find((s) => s.id === 'live-data-w4');
  assert.ok(liveData);
  assert.equal(liveData.elements.length, 15);
  assert.equal(liveData.versions.length, 2);
  assert.equal(liveData.versions[0].elements.length, 12);
  assert.equal(liveData.versions[1].elements.length, 15);

  const livePsyc = INITIAL_LIVE_SESSIONS.find((s) => s.id === 'live-psyc-w4');
  assert.ok(livePsyc);
  assert.equal(livePsyc.elements.length, 3);

  for (const asg of INITIAL_ASSIGNMENTS) {
    const rubricSum = asg.rubric.reduce((acc, crit) => acc + crit.maxPoints, 0);
    assert.equal(rubricSum, asg.points, `Rubric sum mismatch for ${asg.id}`);
  }
});

test('seedData contains German language learning (DaF) content and zero leftover old-demo strings', () => {
  for (const course of INITIAL_COURSES) {
    assert.match(course.code, /^DAF\s+\d+$/);
    assert.match(course.title, /Deutsch|Schreiben|Sprechen|Grammatik/i);
  }

  const serialized = JSON.stringify({
    STUDENTS,
    INITIAL_COURSES,
    INITIAL_EXAMS,
    INITIAL_ATTENDANCE,
    INITIAL_LIVE_SESSIONS,
    INITIAL_LESSONS,
    INITIAL_ASSIGNMENTS,
    INITIAL_SUBMISSIONS,
    INITIAL_RELEASE_HISTORY,
    INITIAL_FOLDERS,
    INITIAL_FILES,
    INITIAL_RECOMMENDATIONS,
    INITIAL_AGENT_TASKS,
    INITIAL_ANNOUNCEMENTS,
    INITIAL_QA_POSTS,
  });

  for (const term of BANNED_OLD_DEMO_TERMS) {
    assert.equal(
      serialized.includes(term),
      false,
      `Found leftover old-demo string "${term}" in seedData.ts`
    );
  }
});

test('submission annotations and aiDraft quotes are exact substrings and criterionIds match rubrics', () => {
  const assignmentById = new Map(INITIAL_ASSIGNMENTS.map((a) => [a.id, a]));

  for (const sub of INITIAL_SUBMISSIONS) {
    const asg = assignmentById.get(sub.assignmentId);
    assert.ok(asg, `Missing assignment ${sub.assignmentId} for ${sub.id}`);
    const validCriterionIds = new Set(asg.rubric.map((r) => r.id));

    for (const ann of sub.annotations) {
      assert.ok(
        isAnnotationQuoteInSubmission(ann.quote, {
          textResponse: sub.textResponse,
          attachmentText: sub.attachmentText,
        }),
        `Submission ${sub.id} annotation quote "${ann.quote}" is not an exact substring of submission text`
      );
    }

    if (sub.aiDraft) {
      const targetRevIdx =
        typeof sub.aiDraft.generatedForRevision === 'number' &&
        sub.aiDraft.generatedForRevision >= 1 &&
        sub.aiDraft.generatedForRevision <= sub.revisions.length
          ? sub.aiDraft.generatedForRevision - 1
          : null;
      const targetRevision = targetRevIdx !== null ? sub.revisions[targetRevIdx] : undefined;
      const quoteTarget =
        targetRevIdx !== null && sub.aiDraft.generatedForRevision < sub.revisions.length && targetRevision
          ? { textResponse: targetRevision.textResponse, attachmentText: sub.attachmentText }
          : { textResponse: sub.textResponse, attachmentText: sub.attachmentText };

      for (const ann of sub.aiDraft.annotations) {
        assert.ok(
          isAnnotationQuoteInSubmission(ann.quote, quoteTarget),
          `Submission ${sub.id} aiDraft annotation quote "${ann.quote}" not found in target revision text`
        );
      }

      for (const finding of sub.aiDraft.findings ?? []) {
        assert.ok(
          isAnnotationQuoteInSubmission(finding.quote, quoteTarget),
          `Submission ${sub.id} aiDraft finding quote "${finding.quote}" not found in target revision text`
        );
        if (finding.criterionId) {
          assert.ok(
            validCriterionIds.has(finding.criterionId),
            `Submission ${sub.id} aiDraft finding criterionId "${finding.criterionId}" missing from ${asg.id} rubric`
          );
        }
      }
    }
  }
});

test('seeded live session answer keys and student attempts align', () => {
  for (const sess of INITIAL_LIVE_SESSIONS) {
    for (const el of sess.elements) {
      if (el.type === 'mcq') {
        assert.ok(Array.isArray(el.options) && el.options.length >= 2);
        assert.ok(
          typeof el.correctOptionIndex === 'number' &&
            el.correctOptionIndex >= 0 &&
            el.correctOptionIndex < el.options.length,
          `Invalid correctOptionIndex on ${sess.id}/${el.id}`
        );
      }
      if (el.type === 'gap_fill') {
        assert.ok(el.gapTemplate && Array.isArray(el.gapAnswers));
        const blankCount = el.gapTemplate.split('___').length - 1;
        assert.equal(blankCount, el.gapAnswers.length, `Gap blank mismatch on ${sess.id}/${el.id}`);
      }
      if (el.type === 'sort_list') {
        assert.ok(Array.isArray(el.sortItems) && el.sortItems.length >= 2);
      }
      if (el.type === 'pair_match') {
        assert.ok(Array.isArray(el.pairs) && el.pairs.length >= 2);
      }
    }

    for (const attempt of Object.values(sess.attempts)) {
      const autoScore = scoreLiveAnswers(sess.elements, attempt.answers);
      assert.ok(autoScore > 0, `Expected positive autoScore for ${sess.id}/${attempt.studentId}`);
    }
  }
});
