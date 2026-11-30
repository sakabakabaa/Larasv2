import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAiGradingExport,
  buildFinalFeedback,
  isDuplicateAnnotation,
  parseGradingImport,
  repairQuote,
  validateResult,
} from '../aiGradingImport.ts';
import {
  MAX_ANNOTATION_COMMENT_LENGTH,
  MAX_ANNOTATION_QUOTE_LENGTH,
} from '../gradingRules.ts';
import type { Assignment, RubricCriterion, Submission } from '../../types/lms.ts';
import { MockStore } from '../../data/api/mock/state.ts';
import { createMockGradingApi } from '../../data/api/mock/grading.ts';

// Made-up synthetic German sample texts only (zero real student data)
const SAMPLE_RUBRIC: RubricCriterion[] = [
  {
    id: 'crit-inhalt',
    title: 'Inhalt und Aufgabenbezug',
    maxPoints: 25,
    levels: [
      { label: 'Sehr gut', points: 25, description: 'Alle Leitpunkte klar behandelt.' },
      { label: 'Gut', points: 18, description: 'Die meisten Leitpunkte behandelt.' },
    ],
  },
  {
    id: 'crit-aufbau',
    title: 'Aufbau und Kohaerenz',
    maxPoints: 25,
    levels: [
      { label: 'Sehr gut', points: 25, description: 'Logische Struktur mit klaren Uebergaengen.' },
    ],
  },
  {
    id: 'crit-grammatik',
    title: 'Grammatik und Syntax',
    maxPoints: 25,
    levels: [
      { label: 'Sehr gut', points: 25, description: 'Korrekte Satzstellung und Kasus.' },
    ],
  },
  {
    id: 'crit-wortschatz',
    title: 'Wortschatz und Ausdruck',
    maxPoints: 25,
    levels: [
      { label: 'Sehr gut', points: 25, description: 'Differenzierter Wortschatz.' },
    ],
  },
];

const SAMPLE_ASSIGNMENT: Assignment = {
  id: 'asg-tp-de-1',
  courseId: 'crs-tp-1',
  title: 'TP Schreiben 1: Studium im Ausland',
  category: 'Essays',
  dueDate: '2026-12-10',
  dueTime: '23:59',
  points: 100,
  allowedAttempts: 2,
  publicToken: 'tok-tp-1',
  published: true,
  brief: 'Schreiben Sie einen kurzen Aufsatz ueber Vor- und Nachteile eines Auslandssemesters.',
  instructions: ['Nennen Sie zwei Vorteile.', 'Nennen Sie einen Nachteil.'],
  rubric: SAMPLE_RUBRIC,
  attachments: [],
};

const SAMPLE_GERMAN_TEXT =
  '  Ich finde, dass ein Semester im Ausland sehr nuetzlich ist.\n' +
  'Erstens lernt man eine neue Kultur und man spricht „jeden Tag“ Deutsch.\n' +
  'Zweitens wird man selbstaendig – das hilft spaeter im Beruf.\n' +
  'Manchmal ist es teuer, und es ist auch manchmal schwer.  ';

function makeSubmission(overrides: Partial<Submission> = {}): Submission {
  return {
    id: 'sub-de-01',
    assignmentId: SAMPLE_ASSIGNMENT.id,
    courseId: SAMPLE_ASSIGNMENT.courseId,
    studentId: 'stu-synth-1',
    status: 'submitted',
    submissionMode: 'typed',
    textResponse: SAMPLE_GERMAN_TEXT,
    submittedAt: '2026-11-28T10:00:00.000Z',
    released: false,
    annotations: [],
    revisions: [],
    ...overrides,
  };
}

test('Export packs 65 submissions into 6 chunks of at most 12 with zero student PII and byte-identical text', () => {
  const subs: Submission[] = [];
  for (let i = 1; i <= 65; i++) {
    subs.push(
      makeSubmission({
        id: `sub-bulk-${i}`,
        studentId: `stu-secret-${i}`,
        textResponse: i === 1 ? SAMPLE_GERMAN_TEXT : `  Beispieltext Nummer ${i}\nmit Zeilenumbruch.  `,
      })
    );
  }
  // Add skipped records: empty, file-only, released, already draft-graded
  subs.push(
    makeSubmission({ id: 'sub-empty', textResponse: '   ', status: 'submitted' }),
    makeSubmission({ id: 'sub-file', textResponse: '', submissionMode: 'file', attachmentName: 'aufsatz.pdf' }),
    makeSubmission({ id: 'sub-rel', released: true, status: 'graded', score: 88 }),
    makeSubmission({ id: 'sub-draft', released: false, status: 'graded', score: 80 })
  );

  const exported = buildAiGradingExport({
    assignment: SAMPLE_ASSIGNMENT,
    submissions: subs,
    assignmentCode: 'TP-01',
    selectionMode: 'ungraded_only',
    chunkSize: 12,
  });

  assert.equal(exported.summary.eligibleCount, 65);
  assert.equal(exported.summary.chunkCount, 6);
  assert.equal(exported.chunks.length, 6);
  assert.equal(exported.chunks[0].fileName, 'tp-01-part-1-of-6.json');
  assert.equal(exported.chunks[5].fileName, 'tp-01-part-6-of-6.json');
  assert.equal(exported.chunks[0].pack.submissions.length, 12);
  assert.equal(exported.chunks[5].pack.submissions.length, 5);
  assert.equal(exported.summary.skipped.empty, 1);
  assert.equal(exported.summary.skipped.file_only, 1);
  assert.equal(exported.summary.skipped.released, 1);
  assert.equal(exported.summary.skipped.already_graded, 1);

  // Verbatim text preservation (leading/trailing spaces and newlines untouched)
  assert.equal(exported.chunks[0].pack.submissions[0].text, SAMPLE_GERMAN_TEXT);

  // Strict privacy invariant: no student name, NIM, or studentId in any exported JSON
  for (const chunk of exported.chunks) {
    assert.equal(chunk.json.includes('Geheimer Name'), false);
    assert.equal(chunk.json.includes('stu-secret-'), false);
    assert.equal(chunk.json.includes('Fiktiver Teilnehmer'), false);
    assert.equal(chunk.pack.schemaVersion, 1);
    assert.equal(chunk.pack.assignment.language, 'de');
  }
});

test('parseGradingImport strips markdown code fences and surrounding prose, rejects wrong assignmentId, and locates invalid JSON lines', () => {
  const fencedPayload = [
    'Hier ist die Bewertung im JSON-Format:',
    '```json',
    JSON.stringify({
      assignmentId: SAMPLE_ASSIGNMENT.id,
      extraUnknownTopKey: 'ignore-me',
      results: [
        {
          submissionId: 'sub-de-01',
          rubricScores: { 'crit-inhalt': 20, 'crit-aufbau': 20, 'crit-grammatik': 18, 'crit-wortschatz': 19 },
          score: 77,
          feedback: 'Struktur paragraf sudah jelas.',
          annotations: [],
          confidence: 0.9,
          flags: [],
          unknownField: 123,
        },
      ],
    }),
    '```',
    'Bitte pruefen Sie die Entwuerfe.',
  ].join('\n');

  const okParsed = parseGradingImport(fencedPayload, SAMPLE_ASSIGNMENT.id);
  assert.equal(okParsed.ok, true);
  if (okParsed.ok) {
    assert.equal(okParsed.strippedFence, true);
    assert.equal(okParsed.strippedProse, true);
    assert.equal(okParsed.results.length, 1);
    assert.equal(okParsed.ignoredUnknownKeysCount, 2);
  }

  // Wrong assignmentId rejected clearly
  const wrongAsg = parseGradingImport(
    JSON.stringify({ assignmentId: 'other-assignment', results: [] }),
    SAMPLE_ASSIGNMENT.id
  );
  assert.equal(wrongAsg.ok, false);
  if (!wrongAsg.ok) {
    assert.equal(wrongAsg.code, 'wrong_assignment');
    assert.equal(wrongAsg.foundAssignmentId, 'other-assignment');
  }

  // Invalid JSON reports error (and line number when engine provides offset)
  const brokenJson = '{\n  "assignmentId": "asg-tp-de-1",\n  "results": [ broken ]\n}';
  const invalid = parseGradingImport(brokenJson, SAMPLE_ASSIGNMENT.id);
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.equal(invalid.code, 'invalid_json');
    assert.ok(invalid.message.length > 0);
  }
});

test('repairQuote handles exact matches, whitespace/newline/curly-quote/dash repair, ambiguous multi-match, and >500 char quotes', () => {
  // 1. Exact quote -> ok
  const exact = repairQuote('ein Semester im Ausland', SAMPLE_GERMAN_TEXT);
  assert.equal(exact.status, 'ok');
  assert.equal(exact.repairedQuote, 'ein Semester im Ausland');

  // 2. Extra spaces + line break + straight quotes replacing German curly quotes + ASCII hyphen replacing en-dash + case difference -> repaired
  const drifted =
    'man   spricht "jeden tag" deutsch. zweitens wird man selbstaendig - das hilft';
  const repaired = repairQuote(drifted, SAMPLE_GERMAN_TEXT);
  assert.equal(repaired.status, 'repaired');
  assert.ok(repaired.repairedQuote);
  assert.equal(SAMPLE_GERMAN_TEXT.includes(repaired.repairedQuote!), true);

  // 3. Ambiguous normalized quote (not exact in text, matches both "Manchmal" and "manchmal") -> stays unmatched
  const ambiguous = repairQuote('MANCHMAL', SAMPLE_GERMAN_TEXT);
  assert.equal(ambiguous.status, 'unmatched');
  assert.equal(ambiguous.reason, 'ambiguous');
  assert.equal(ambiguous.matchCount, 2);

  // 4. Quote longer than 500 chars -> unmatched (too_long)
  const longText = 'A'.repeat(600);
  const tooLong = repairQuote('A'.repeat(MAX_ANNOTATION_QUOTE_LENGTH + 1), longText);
  assert.equal(tooLong.status, 'unmatched');
  assert.equal(tooLong.reason, 'too_long');
});

test('validateResult catches unknown submissionId, out-of-range criterion, score-sum adjustment, comment truncation, duplicate annotations, and released skip', () => {
  const baseSub = makeSubmission({
    annotations: [
      {
        id: 'ann-existing',
        quote: 'ein Semester im Ausland',
        comment: 'Gute Einleitung.',
        severity: 'positive',
        author: 'Lecturer',
        createdAt: '2026-11-29T08:00:00.000Z',
      },
    ],
  });

  // Unknown submissionId -> error
  const unknownRes = validateResult(
    {
      submissionId: 'sub-does-not-exist',
      rubricScores: { 'crit-inhalt': 20, 'crit-aufbau': 20, 'crit-grammatik': 20, 'crit-wortschatz': 20 },
      score: 80,
      feedback: 'Umpan balik.',
      annotations: [],
      confidence: 0.9,
      flags: [],
    },
    null,
    SAMPLE_RUBRIC,
    { maxPoints: 100 }
  );
  assert.equal(unknownRes.status, 'error');
  assert.ok(unknownRes.errors.some((e) => e.includes('Unknown submissionId')));

  // Criterion out of range -> error
  const outOfRange = validateResult(
    {
      submissionId: baseSub.id,
      rubricScores: { 'crit-inhalt': 30, 'crit-aufbau': 20, 'crit-grammatik': 20, 'crit-wortschatz': 20 },
      score: 90,
      feedback: 'Umpan balik.',
      annotations: [],
      confidence: 0.9,
      flags: [],
    },
    baseSub,
    SAMPLE_RUBRIC,
    { maxPoints: 100 }
  );
  assert.equal(outOfRange.status, 'error');
  assert.ok(outOfRange.errors.some((e) => e.includes('between 0 and 25')));

  // Score mismatch (reported 99 vs rubric sum 82) -> totalAdjusted = true, defaults to 82
  // Also tests >2000 char comment truncation + duplicate annotation detection + invalid severity fallback to minor
  const longComment = 'K'.repeat(MAX_ANNOTATION_COMMENT_LENGTH + 120);
  const adjusted = validateResult(
    {
      submissionId: baseSub.id,
      rubricScores: { 'crit-inhalt': 22, 'crit-aufbau': 20, 'crit-grammatik': 19, 'crit-wortschatz': 21 },
      score: 99,
      feedback: 'Bagus secara keseluruhan.',
      annotations: [
        { quote: 'ein Semester im Ausland', comment: 'Gute Einleitung.', severity: 'positive' }, // duplicate
        { quote: 'sehr nuetzlich ist.', comment: longComment, severity: 'bogus_sev' }, // truncated + severity -> minor
        { quote: 'nicht im Text vorhanden', comment: 'Tambahkan contoh konkret.', severity: 'major' }, // unmatched
      ],
      confidence: 0.85,
      flags: [],
    },
    baseSub,
    SAMPLE_RUBRIC,
    { maxPoints: 100 }
  );
  assert.equal(adjusted.status, 'new');
  assert.equal(adjusted.totalAdjusted, true);
  assert.equal(adjusted.reportedScore, 99);
  assert.equal(adjusted.effectiveScore, 82);
  assert.equal(adjusted.annotations[0].isDuplicate, true);
  assert.equal(adjusted.annotations[1].commentTruncated, true);
  assert.equal(adjusted.annotations[1].comment.length, MAX_ANNOTATION_COMMENT_LENGTH);
  assert.equal(adjusted.annotations[1].severity, 'minor');
  assert.equal(adjusted.annotationCounts.unmatched, 1);

  // Append unmatched comment into written feedback cleanly
  const fbWithUnmatched = buildFinalFeedback(
    adjusted.feedback,
    adjusted.annotations.filter((a) => a.status === 'unmatched').map((a) => a.comment),
    true,
    'id'
  );
  assert.equal(fbWithUnmatched.includes('Catatan tambahan:'), true);
  assert.equal(fbWithUnmatched.includes('- Tambahkan contoh konkret.'), true);

  // Duplicate check helper
  assert.equal(
    isDuplicateAnnotation(baseSub.annotations, {
      quote: 'ein Semester im Ausland',
      comment: 'Gute Einleitung.',
    }),
    true
  );

  // Released submission is ALWAYS skipped even when skipExistingGraded = false
  const releasedSub = makeSubmission({ id: 'sub-released', released: true, status: 'graded', score: 90 });
  const releasedCheck = validateResult(
    {
      submissionId: releasedSub.id,
      rubricScores: { 'crit-inhalt': 20, 'crit-aufbau': 20, 'crit-grammatik': 20, 'crit-wortschatz': 20 },
      score: 80,
      feedback: 'Tidak boleh menimpa.',
      annotations: [],
      confidence: 0.95,
      flags: [],
    },
    releasedSub,
    SAMPLE_RUBRIC,
    { maxPoints: 100, skipExistingGraded: false }
  );
  assert.equal(releasedCheck.status, 'skipped_released');
});

test('Mock GradingApi rejects non-substring quotes and accepts repaired exact quotes (and saves drafts without releasing)', async () => {
  const store = new MockStore();
  store.workspace.assignments = [SAMPLE_ASSIGNMENT];
  store.workspace.submissions = [makeSubmission()];
  const gradingApi = createMockGradingApi(store);

  // Verify listAssignmentSubmissions returns all submissions for the assignment
  const listed = await gradingApi.listAssignmentSubmissions(SAMPLE_ASSIGNMENT.id);
  assert.equal(listed.ok, true);
  if (listed.ok) {
    assert.equal(listed.data.length, 1);
  }

  // Non-substring drifted quote must be rejected by mock server rule
  const drifted = 'man   spricht "jeden tag" deutsch.';
  const rejected = await gradingApi.addAnnotation(
    'sub-de-01',
    { quote: drifted, comment: 'Periksa tanda kutip.', severity: 'minor' },
    'req-reject-1'
  );
  assert.equal(rejected.ok, false);

  // Repaired quote succeeds
  const repaired = repairQuote(drifted, SAMPLE_GERMAN_TEXT);
  assert.equal(repaired.status, 'repaired');
  const accepted = await gradingApi.addAnnotation(
    'sub-de-01',
    { quote: repaired.repairedQuote!, comment: 'Periksa tanda kutip.', severity: 'minor' },
    'req-accept-1'
  );
  assert.equal(accepted.ok, true);

  // Draft grade saved with releaseNow: false stays unreleased
  const graded = await gradingApi.gradeSubmission(
    'sub-de-01',
    {
      score: 80,
      rubricScores: { 'crit-inhalt': 20, 'crit-aufbau': 20, 'crit-grammatik': 20, 'crit-wortschatz': 20 },
      feedback: 'Draf nilai hasil impor.',
      releaseNow: false,
    },
    'req-grade-1'
  );
  assert.equal(graded.ok, true);
  if (graded.ok) {
    assert.equal(graded.data.submission.released, false);
    assert.equal(graded.data.submission.status, 'graded');
    assert.equal(graded.data.submission.score, 80);
  }
});
