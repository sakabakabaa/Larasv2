import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveStudentThreadTitle,
  detectActiveAssignmentReference,
  normalizeStudentStudioMode,
  type StudentStudioTurn,
} from '../studentStudio.ts';
import { extractStudentThreadArtifacts } from '../../components/ai-studio/studioArtifacts.ts';

test('normalizeStudentStudioMode maps legacy and valid modes safely', () => {
  assert.equal(normalizeStudentStudioMode('hint'), 'hint');
  assert.equal(normalizeStudentStudioMode('practice_hint'), 'hint');
  assert.equal(normalizeStudentStudioMode('generate_quiz'), 'practice');
  assert.equal(normalizeStudentStudioMode('writing'), 'writing');
  assert.equal(normalizeStudentStudioMode('unknown_mode'), 'assistant');
});

test('deriveStudentThreadTitle strips slash commands and trims long prompts', () => {
  assert.equal(deriveStudentThreadTitle('/latihan Perfekt vs Präteritum'), 'Perfekt vs Präteritum');
  const longText = 'Tolong jelaskan perbedaan Dativ dan Akkusativ dengan contoh kalimat sehari-hari di kelas A1';
  const title = deriveStudentThreadTitle(longText);
  assert.ok(title.length <= 57);
  assert.ok(title.endsWith('…'));
});

import { buildCourseScopeSystemRule } from '../../../server/ai/studentHelpPrompt.ts';

test('detectActiveAssignmentReference triggers Socratic guard on title, solve intent, and pasted assignment body', () => {
  const unsubmitted = [
    {
      title: 'TP 1 - Mein Alltag',
      brief: 'Schreiben Sie einen kurzen Text über Ihren typischen Tag von morgens bis abends auf Deutsch.',
      instructions: ['Verwenden Sie mindestens drei trennbare Verben im Präsens.'],
      elementPrompts: ['Beschreiben Sie, wann Sie aufstehen und was Sie am Wochenende gern machen.'],
    },
    {
      title: 'Quiz Kapitel 3',
      brief: 'Latihan artikel dan kasus Akkusativ.',
    },
  ];

  const byTitle = detectActiveAssignmentReference(
    'Bantu saya dengan TP 1 - Mein Alltag dong',
    unsubmitted
  );
  assert.equal(byTitle.triggered, true);
  assert.equal(byTitle.matchedTitle, 'TP 1 - Mein Alltag');
  assert.equal(byTitle.reason, 'title');

  const byIntent = detectActiveAssignmentReference(
    'Tolong buatkan jawaban lengkap untuk latihan ini',
    unsubmitted
  );
  assert.equal(byIntent.triggered, true);
  assert.equal(byIntent.reason, 'solve_intent');

  // Pasted raw assignment question without mentioning the title or saying "kerjakan"
  const byPastedBrief = detectActiveAssignmentReference(
    'Schreiben Sie einen kurzen Text über Ihren typischen Tag von morgens bis abends auf Deutsch.',
    unsubmitted
  );
  assert.equal(byPastedBrief.triggered, true);
  assert.equal(byPastedBrief.matchedTitle, 'TP 1 - Mein Alltag');
  assert.equal(byPastedBrief.reason, 'content_overlap');

  const byPastedElement = detectActiveAssignmentReference(
    'Beschreiben Sie, wann Sie aufstehen und was Sie am Wochenende gern machen.',
    unsubmitted
  );
  assert.equal(byPastedElement.triggered, true);
  assert.equal(byPastedElement.matchedTitle, 'TP 1 - Mein Alltag');
  assert.equal(byPastedElement.reason, 'content_overlap');

  const normalConcept = detectActiveAssignmentReference(
    'Apa perbedaan artikel der, die, dan das?',
    unsubmitted
  );
  assert.equal(normalConcept.triggered, false);
});

test('buildCourseScopeSystemRule scopes replies to the active course and declines off-topic requests', () => {
  const rule = buildCourseScopeSystemRule('JR241', 'VERSTEHEN A1');
  assert.ok(rule.includes('JR241 — VERSTEHEN A1'));
  assert.ok(rule.toLowerCase().includes('politely decline'));
  assert.ok(rule.toLowerCase().includes('never bypass'));
});

test('extractStudentThreadArtifacts extracts practice sets, charts, and sanitized SVGs', () => {
  const turns: StudentStudioTurn[] = [
    {
      id: 'stm-1',
      threadId: 'sth-1',
      role: 'student',
      mode: 'practice',
      text: 'Buatkan latihan Perfekt',
      createdAt: '2026-12-05T02:00:00Z',
    },
    {
      id: 'stm-2',
      threadId: 'sth-1',
      role: 'ai',
      mode: 'practice',
      text: [
        'Berikut rangkuman latihanmu:',
        '```chart',
        JSON.stringify({
          type: 'bar',
          title: 'Progres Nilai Saya',
          labels: ['TP 1', 'TP 2'],
          series: [{ name: 'Skor', values: [82, 90] }],
        }),
        '```',
        '```svg',
        '<svg viewBox="0 0 120 60"><title>Satzklammer</title><rect width="100" height="40"/></svg>',
        '```',
      ].join('\n'),
      createdAt: '2026-12-05T02:00:05Z',
      practiceArtifacts: [
        {
          id: 'spa-1',
          title: 'Flashcards Perfekt A1',
          elements: [
            {
              id: 'el-1',
              type: 'flashcards',
              title: 'Partizip II',
              instruction: 'Balik kartu untuk melihat bentuk Perfekt.',
              instructionDe: '',
              showGerman: false,
              points: 0,
              layoutWidth: 'full',
              flashcards: [{ id: 'fc-1', front: 'gehen', back: 'ist gegangen' }],
            },
          ],
        },
      ],
    },
  ];

  const artifacts = extractStudentThreadArtifacts(turns, 'crs-jr241');
  assert.equal(artifacts.length, 3);
  assert.equal(artifacts[0].kind, 'practice');
  assert.equal(artifacts[0].title, 'Flashcards Perfekt A1');
  assert.equal(artifacts[1].kind, 'chart');
  assert.equal(artifacts[1].title, 'Progres Nilai Saya');
  assert.equal(artifacts[2].kind, 'svg');
  assert.equal(artifacts[2].title, 'Satzklammer');
});
