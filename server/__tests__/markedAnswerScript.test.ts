import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMarkedSegments,
  buildScriptMarks,
  computeScoreStats,
  countWords,
  formatCorrectionComment,
  isAiAnnotationAuthor,
  mergeAiFeedback,
  parseCorrectionComment,
  sliceSegmentsByLines,
  type ScriptMarkItem,
} from '../../src/shared/markedScript';
import type { AssignmentParticipantRow } from '../../src/shared/gradingRules';

test('buildMarkedSegments preserves 100% of original text and anchors multiple non-overlapping quotes', () => {
  const text = 'Alpha beta gamma.\nDelta epsilon zeta.';
  const marks: ScriptMarkItem[] = [
    {
      id: 'm1',
      source: 'ai',
      quote: 'beta',
      comment: 'Minor note',
      severity: 'minor',
      status: 'pending',
    },
    {
      id: 'm2',
      source: 'lecturer',
      quote: 'epsilon',
      comment: 'Major issue',
      severity: 'major',
      status: 'manual',
    },
  ];

  const built = buildMarkedSegments(text, marks);
  const reconstructed = built.segments.map((s) => s.text).join('');
  assert.equal(reconstructed, text);
  assert.equal(built.anchoredMarkIds.size, 2);
  assert.equal(built.unanchoredMarks.length, 0);

  const lines = sliceSegmentsByLines(text, built.segments);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].lineNumber, 1);
  assert.equal(lines[0].segments.map((s) => s.text).join(''), 'Alpha beta gamma.');
  assert.equal(lines[1].lineNumber, 2);
  assert.equal(lines[1].segments.map((s) => s.text).join(''), 'Delta epsilon zeta.');
});

test('buildMarkedSegments handles duplicate quotes on separate occurrences and prioritizes higher severity on overlaps', () => {
  const text = 'The model uses model bias.';
  const marks: ScriptMarkItem[] = [
    {
      id: 'a1',
      source: 'ai',
      quote: 'model',
      comment: 'First occurrence',
      severity: 'minor',
      status: 'pending',
    },
    {
      id: 'a2',
      source: 'lecturer',
      quote: 'model',
      comment: 'Second occurrence',
      severity: 'major',
      status: 'manual',
    },
    {
      id: 'a3',
      source: 'ai',
      quote: 'nonexistent phrase',
      comment: 'Should remain unanchored',
      severity: 'minor',
      status: 'pending',
    },
  ];

  const built = buildMarkedSegments(text, marks);
  assert.equal(built.segments.map((s) => s.text).join(''), text);
  assert.equal(built.anchoredMarkIds.has('a1'), true);
  assert.equal(built.anchoredMarkIds.has('a2'), true);
  assert.equal(built.unanchoredMarks.map((m) => m.id).includes('a3'), true);
});

test('buildScriptMarks excludes stale AI findings while keeping lecturer annotations', () => {
  const sub = {
    annotations: [
      {
        id: 'ann-1',
        quote: 'confidence interval',
        comment: 'Nice phrasing',
        severity: 'positive' as const,
        author: 'Dr. Sari',
        createdAt: '2026-11-20T00:00:00Z',
      },
    ],
    aiDraft: {
      generatedAt: '2026-11-20T00:00:00Z',
      generatedForRevision: 1,
      summaryFeedback: 'Summary',
      strengths: [],
      improvements: [],
      annotations: [],
      findings: [
        {
          id: 'f-1',
          quote: '95% chance',
          comment: 'Frequentist misconception',
          severity: 'major' as const,
          status: 'pending' as const,
        },
        {
          id: 'f-2',
          quote: 'rejected quote',
          comment: 'Rejected',
          severity: 'minor' as const,
          status: 'rejected' as const,
        },
      ],
      approved: false,
      missedErrors: [],
    },
  };

  const freshMarks = buildScriptMarks(sub, { isAiStale: false });
  assert.deepEqual(
    freshMarks.map((m) => m.id),
    ['f-1', 'ann-1']
  );

  const staleMarks = buildScriptMarks(sub, { isAiStale: true });
  assert.deepEqual(
    staleMarks.map((m) => m.id),
    ['ann-1']
  );
});

test('mergeAiFeedback fills empty field, appends below existing notes, and avoids duplicates', () => {
  assert.equal(mergeAiFeedback('', 'Saran AI bagus.'), 'Saran AI bagus.');
  assert.equal(
    mergeAiFeedback('Catatan dosen.', 'Saran AI bagus.'),
    'Catatan dosen.\n\nSaran AI bagus.'
  );
  assert.equal(
    mergeAiFeedback('Catatan dosen.\n\nSaran AI bagus.', 'Saran AI bagus.'),
    'Catatan dosen.\n\nSaran AI bagus.'
  );
});

test('computeScoreStats and countWords compute collection %, average, highest, and lowest accurately', () => {
  assert.equal(countWords('  satu   dua\ntiga  '), 3);
  assert.equal(countWords('   '), 0);

  const makeRow = (
    status: 'not_started' | 'submitted' | 'graded',
    effectiveScore: number | null,
    released = false
  ): AssignmentParticipantRow =>
    ({
      student: { id: 's', name: 'S', nim: '1', email: 's@x', initials: 'S' },
      submission: status === 'not_started' ? null : { id: 'sub', status, released },
      assignment: { id: 'a', points: 100 },
      readiness: null,
      hasPendingAi: false,
      isReadyToPublish: false,
      isGraded: status === 'graded',
      isLate: false,
      effectiveScore,
      submittedTimestamp: 0,
    }) as unknown as AssignmentParticipantRow;

  const stats = computeScoreStats([
    makeRow('graded', 90, true),
    makeRow('graded', 80, false),
    makeRow('submitted', null, false),
    makeRow('not_started', null, false),
  ]);

  assert.equal(stats.totalParticipants, 4);
  assert.equal(stats.collectedCount, 3);
  assert.equal(stats.collectionPct, 75);
  assert.equal(stats.gradedCount, 2);
  assert.equal(stats.releasedCount, 1);
  assert.equal(stats.averageScore, 85);
  assert.equal(stats.highestScore, 90);
  assert.equal(stats.lowestScore, 80);
});

test('buildScriptMarks falls back to legacy aiDraft.annotations and parseCorrectionComment extracts German inline corrections', () => {
  const legacySub = {
    annotations: [],
    aiDraft: {
      generatedAt: '2026-11-25T09:18:00Z',
      generatedForRevision: 1,
      summaryFeedback: 'Gut',
      strengths: [],
      improvements: [],
      annotations: [
        {
          quote: 'mein Zug fährt um 16:15 Uhr von Gleis 4 ab',
          comment: 'Trennbare Verben tepat.',
        },
      ],
      approved: false,
      missedErrors: [],
    },
  };

  const marks = buildScriptMarks(legacySub, { isAiStale: false });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].quote, 'mein Zug fährt um 16:15 Uhr von Gleis 4 ab');
  assert.equal(marks[0].source, 'ai');

  const formatted = formatCorrectionComment('einen Kaffee', 'Akkusativ maskulin.');
  assert.equal(formatted, 'Koreksi: einen Kaffee — Akkusativ maskulin.');
  const parsed = parseCorrectionComment(formatted);
  assert.equal(parsed.correction, 'einen Kaffee');
  assert.equal(parsed.explanation, 'Akkusativ maskulin.');
});

test('buildScriptMarks marks persisted LARAS AI annotations as authoredByAi while keeping edit routing intact', () => {
  assert.equal(isAiAnnotationAuthor('LARAS AI'), true);
  assert.equal(isAiAnnotationAuthor('  laras ai  '), true);
  assert.equal(isAiAnnotationAuthor('AI'), true);
  assert.equal(isAiAnnotationAuthor('Aisyah Putri'), false);
  assert.equal(isAiAnnotationAuthor('Novia Anjani Dewi'), false);

  const marks = buildScriptMarks({
    annotations: [
      {
        id: 'ann-ai',
        quote: 'Ich wohne in Bandung.',
        comment: 'Struktur tepat.',
        severity: 'positive',
        author: 'LARAS AI',
        createdAt: '2026-11-25T09:18:00Z',
      },
      {
        id: 'ann-lec',
        quote: 'Bandung',
        comment: 'Catatan dosen.',
        severity: 'minor',
        author: 'Aisyah Putri',
        createdAt: '2026-11-25T09:20:00Z',
      },
    ],
  });

  assert.equal(marks[0].source, 'lecturer');
  assert.equal(marks[0].authoredByAi, true);
  assert.equal(marks[1].source, 'lecturer');
  assert.equal(marks[1].authoredByAi, false);
});
