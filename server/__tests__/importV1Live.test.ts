import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { eq, sql } from 'drizzle-orm';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { attendanceRecords, attendanceSessions, courseFiles, courseSections, courses, enrollments, liveAttempts, liveSessions, users, assignments, submissions } from '../db/schema.ts';
import { parseStageList, runImport } from '../../scripts/import-v1/importer.ts';
import { renderReport, type ImportReport } from '../../scripts/import-v1/report.ts';
import { apportion, buildSessionPlan, mapActivityAnswers, sessionScore } from '../../scripts/import-v1/liveContent.ts';
import { IMPORT_VERSION_ID, classifySession } from '../../scripts/import-v1/importerStage5.ts';
import { computeLiveSessionMaxPoints } from '../../src/shared/gradingRules.ts';
import { checkPublishIssues, validateBuilderText } from '../../src/shared/publishIssues.ts';
import { normalizeActivitiesMeta, normalizeElementActivityIds, validateActivities } from '../../src/shared/activities.ts';
import { liveAnswerIssue } from '../../src/utils/answerCompleteness.ts';
import { scoreLiveAnswers } from '../../src/shared/liveScoring.ts';
import type { ActivityElement, ActivityMeta } from '../../src/types/lms.ts';
import { buildSyntheticV1 } from './helpers/v1Fixture.ts';

const BASE = ['1', '2', '3'].flatMap((x) => parseStageList([x]).stages);
const S5 = parseStageList(['5']).stages;
let dir = '';
let snapshot = '';

before(async () => {
  await runMigrations();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-v1-live-test-'));
  snapshot = path.join(dir, 'synthetic5.db');
  buildSyntheticV1(snapshot, { liveContent: true });
});

after(async () => {
  await closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function reset(): Promise<void> {
  const db = getDb();
  await db.delete(attendanceRecords);
  await db.delete(attendanceSessions);
  await db.delete(courseFiles);
  await db.delete(submissions);
  await db.delete(assignments);
  await db.delete(enrollments);
  await db.delete(courseSections);
  await db.delete(courses);
  await db.delete(users);
}

/** What stage 4 would have created for the synthetic library file fl1 in course crs1 (2 KiB). */
async function addImportedFile(): Promise<void> {
  await getDb().insert(courseFiles).values({
    id: 'v1-fl1', courseId: 'v1-crs1', name: 'Panduan.pdf', kind: 'pdf', size: '2 KB', sizeBytes: 2048, uploadedAt: 'Mar 1, 2026', tags: [], versions: [],
  });
}

const t = (r: ImportReport, table: string) => {
  const found = r.tables.find((x) => x.v1Table === table);
  assert.ok(found, `table ${table} in report`);
  return found;
};
const counts = (b: Record<string, { count: number }>) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.count]));
const noChange = (r: ImportReport) => r.tables.every((x) => x.inserted === 0 && x.updated === 0 && x.failed.length === 0);

async function dump() {
  const db = getDb();
  return JSON.stringify({
    sessions: await db.select().from(liveSessions).orderBy(liveSessions.id),
    attempts: await db.select().from(liveAttempts).orderBy(liveAttempts.id),
  });
}

async function importedState(withFile = true) {
  await reset();
  const base = await runImport({ snapshotPath: snapshot, commit: true, stages: BASE });
  assert.equal(base.ok, true);
  if (withFile) await addImportedFile();
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
  assert.equal(run.ok, true, renderReport(run));
  return run;
}

const sessionElements = async (id = 'v1-sc10') => {
  const [row] = await getDb().select().from(liveSessions).where(eq(liveSessions.id, id));
  return { row, elements: row.elements as ActivityElement[], activities: row.activities as ActivityMeta[] };
};
const attemptOf = async (student: string, session = 'v1-sc10') => {
  const [a] = await getDb().select().from(liveAttempts).where(sql`${liveAttempts.sessionId} = ${session} AND ${liveAttempts.studentId} = ${student}`);
  return a;
};

test('stage 5: --stages accepts the number and the names; stages 1 to 4 and the default are unchanged', () => {
  assert.deepEqual(parseStageList(['5']).stages, ['livecontent', 'liveresults']);
  assert.deepEqual(parseStageList(['1', '2', '3', '4', '5']).stages.slice(-2), ['livecontent', 'liveresults']);
  assert.deepEqual(parseStageList(['livecontent']).stages, ['livecontent']);
  assert.deepEqual(parseStageList(['3']).stages, ['sectionmap', 'gradebook', 'live']);
  assert.deepEqual(parseStageList(['4']).stages, ['libraryfiles', 'submissionfiles']);
});

test('stage 5 helpers: largest remainder, session score, answer mapping', () => {
  assert.deepEqual(apportion(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(apportion(34, [2, 1]), [23, 11]);
  assert.deepEqual(apportion(3, [1, 1, 1, 1, 1]), [1, 1, 1, 0, 0]);
  assert.deepEqual(apportion(100, [0, 0]), [50, 50]);
  assert.equal(apportion(100, [7, 3, 11, 5]).reduce((a, b) => a + b, 0), 100);
  assert.equal(sessionScore([]), null);
  assert.equal(sessionScore([66.67, 83.33, 90]), 80);
  assert.equal(sessionScore([130]), 100, 'a percent above 100 never exceeds the maximum');
  assert.equal(sessionScore([-5, 0]), 0);
  assert.equal(sessionScore([100, 0]), 50);
});

test('stage 5 before stage 3: nothing to attach to, everything is skipped by reason', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: [...parseStageList(['1']).stages, ...parseStageList(['2']).stages] });
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
  assert.equal(run.ok, true);
  assert.equal(t(run, 'scheduled_class_activities (content)').skipped.session_not_in_target.count, 4);
  assert.equal(t(run, 'scheduled_activity_attempts').skipped.class_not_imported.count, 19);
  assert.equal((await getDb().select().from(liveSessions)).length, 0);
});

test('stage 5 dry run does all the work, reports it, and writes nothing', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: BASE });
  await addImportedFile();
  const before = await dump();
  const run = await runImport({ snapshotPath: snapshot, stages: S5 });
  assert.equal(run.mode, 'dry-run');
  assert.equal(run.ok, true);
  assert.ok(run.liveContent && run.liveContent.sessions.written === 2 && run.liveContent.attempts.filled === 4);
  assert.equal(await dump(), before, 'dry-run must leave the target untouched');
  const [first] = await getDb().select().from(liveSessions).where(eq(liveSessions.id, 'v1-sc10'));
  assert.equal((first.elements as ActivityElement[]).every((e) => e.id.endsWith('-el')), true, 'still the stage 3 placeholders');
});

test('live content: activities become groups of elements with deterministic ids', async () => {
  const run = await importedState();
  const c = t(run, 'scheduled_class_activities (content)');
  assert.deepEqual([c.read, c.updated, c.unchanged, c.skippedTotal], [4, 2, 0, 2]);
  assert.deepEqual(counts(c.skipped), { no_content_to_import: 1, session_not_in_target: 1 }, 'sc1 has no usable content; sc4 belongs to a course that was not imported');

  const { row, elements, activities } = await sessionElements();
  assert.deepEqual(activities, [
    { id: 'v1-aQuiz', title: 'Kuis Sepuluh', plannedMinutes: 10 },
    { id: 'v1-aWs', title: 'Lembar Kerja', plannedMinutes: 15 },
    { id: 'v1-aPlain', title: 'Tugas Menulis', plannedMinutes: 20 },
    { id: 'v1-aMat', title: 'Materi Pelajaran', plannedMinutes: 12 },
    { id: 'v1-aExit', title: 'Tiket Keluar', plannedMinutes: 5 },
    { id: 'v1-aUng', title: 'Tugas Tanpa Nilai', plannedMinutes: 5 },
    { id: 'v1-aUnk', title: 'Kegiatan Aneh' },
  ]);
  assert.deepEqual(
    elements.map((e) => [e.id, e.activityId, e.type]),
    [
      ['v1-aQuiz-1', 'v1-aQuiz', 'text'],
      ['v1-aQuiz-20', 'v1-aQuiz', 'link_file'],
      ['v1-aQuiz-100', 'v1-aQuiz', 'mcq'],
      ['v1-aQuiz-101', 'v1-aQuiz', 'mcq'],
      ['v1-aWs-1', 'v1-aWs', 'text'],
      ['v1-aWs-20', 'v1-aWs', 'link_file'],
      ['v1-aWs-100', 'v1-aWs', 'mcq'],
      ['v1-aWs-101', 'v1-aWs', 'short_answer'],
      ['v1-aWs-102', 'v1-aWs', 'short_answer'],
      ['v1-aWs-303', 'v1-aWs', 'image'], // the item's image file, just before its question
      ['v1-aWs-103', 'v1-aWs', 'mcq'],
      ['v1-aWs-104', 'v1-aWs', 'mcq'],
      ['v1-aWs-105', 'v1-aWs', 'mcq'],
      ['v1-aWs-106', 'v1-aWs', 'mcq'],
      ['v1-aWs-107', 'v1-aWs', 'mcq'],
      ['v1-aWs-108', 'v1-aWs', 'mcq'],
      ['v1-aWs-109', 'v1-aWs', 'short_answer'], // reference answer, not auto-scored
      ['v1-aWs-900', 'v1-aWs', 'writing'], // students wrote free text on this worksheet
      ['v1-aPlain-1', 'v1-aPlain', 'text'],
      ['v1-aPlain-900', 'v1-aPlain', 'writing'],
      ['v1-aMat-1', 'v1-aMat', 'text'],
      ['v1-aMat-2', 'v1-aMat', 'explainer'],
      ['v1-aMat-10', 'v1-aMat', 'video'],
      ['v1-aMat-12', 'v1-aMat', 'video'], // /media/lessons path kept; the relative /videos path and the traversal path are dropped
      ['v1-aMat-4', 'v1-aMat', 'link_file'],
      ['v1-aMat-20', 'v1-aMat', 'link_file'],
      ['v1-aMat-900', 'v1-aMat', 'read_confirm'],
      ['v1-aMat-901', 'v1-aMat', 'writing'], // students wrote a note on this material
      ['v1-aExit-1', 'v1-aExit', 'text'],
      ['v1-aExit-200', 'v1-aExit', 'text'], // plain worksheet block: heading and body in block order, before its item
      ['v1-aExit-100', 'v1-aExit', 'short_answer'],
      ['v1-aExit-900', 'v1-aExit', 'reflection'],
      ['v1-aUng-1', 'v1-aUng', 'text'],
      ['v1-aUng-100', 'v1-aUng', 'short_answer'],
      ['v1-aUng-900', 'v1-aUng', 'writing'],
    ],
    'an unknown kind without content has no elements; the unimported file flMissing and the relative video are dropped'
  );
  const byId = Object.fromEntries(elements.map((e) => [e.id, e]));
  // quiz: answer key, explanation, question text
  assert.deepEqual(
    [byId['v1-aQuiz-100'].options, byId['v1-aQuiz-100'].correctOptionIndex, byId['v1-aQuiz-100'].explanation, byId['v1-aQuiz-100'].instruction],
    [['Eins A', 'Eins B', 'Eins C'], 1, 'Weil B', 'Frage eins?']
  );
  assert.equal(byId['v1-aQuiz-101'].correctOptionIndex, 0);
  // worksheet: bilingual copy, select without options becomes short_answer, the v1 answer key
  const sel = byId['v1-aWs-100'];
  assert.deepEqual([sel.options, sel.instructionDe, sel.instructionId, sel.showGerman], [['der', 'die', 'das'], 'Wähle die richtige Form', 'Pilih bentuk yang benar', true]);
  assert.equal(byId['v1-aWs-102'].type, 'short_answer');
  assert.equal(sel.correctOptionIndex, 1, 'exact key "die" -> option 1');
  assert.equal(byId['v1-aWs-101'].answerKeyText, 'Mein Satz', 'text key: the first accepted value is the one v2 compares');
  assert.equal(byId['v1-aWs-101'].explanation, 'Also accepted: Mein Satz!', 'the other accepted values are kept in the explanation');
  assert.equal(byId['v1-aWs-102'].answerKeyText, 'freie Antwort');
  assert.deepEqual([byId['v1-aWs-104'].correctOptionIndex, byId['v1-aWs-104'].explanation], [1, 'Also accepted: C'], 'several accepted options: the first one is the key');
  assert.equal(byId['v1-aWs-105'].correctOptionIndex, 1, '"nein." matches "Nein" after v1 normalisation');
  assert.equal(byId['v1-aWs-106'].correctOptionIndex, undefined, 'an accepted value that is no option leaves the item without a key');
  assert.equal(byId['v1-aWs-108'].correctOptionIndex, undefined, 'a reference entry on a select item is ignored');
  assert.deepEqual([byId['v1-aWs-109'].answerKeyText, byId['v1-aWs-109'].explanation, byId['v1-aWs-109'].points], ['Beispielantwort', 'Kriterien beachten', 0], 'reference: model answer and rubric, never scored');
  assert.equal(byId['v1-aWs-103'].correctOptionIndex, undefined, 'no key entry: no key');
  // worksheet blocks: plain text blocks around item references are honoured, others are dropped (aUng keeps the item order)
  assert.deepEqual([byId['v1-aExit-200'].title, byId['v1-aExit-200'].bodyText, byId['v1-aExit-200'].instructionDe], ['Hinweis', 'Lies zuerst\n\nBaca dulu', 'Hinweis']);
  // a video under /media/lessons keeps its path; the poster is dropped
  assert.equal(byId['v1-aMat-12'].mediaUrl, '/media/lessons/v3/v3.mp4');
  // files: name and size as v2 seeds do, and the link goes through the authenticated download redirect of the imported course file
  assert.deepEqual([byId['v1-aQuiz-20'].title, byId['v1-aQuiz-20'].mediaName, byId['v1-aQuiz-20'].mediaSizeKb], ['Panduan.pdf', 'Panduan.pdf', 2]);
  assert.equal(byId['v1-aQuiz-20'].linkUrl, '/api/files/v1-fl1/download');
  assert.deepEqual([byId['v1-aWs-303'].mediaUrl, byId['v1-aWs-303'].altText], ['/api/files/v1-fl1/download', 'Mit Bild'], 'worksheet image: download URL, alt text = the prompt');
  assert.equal(elements.filter((e) => e.id.startsWith('v1-aWs-2')).length, 1, 'the same file listed in materials and sources appears once; flMissing is dropped');
  // lesson: goal as instruction, German in the German fields, steps, scene cards and note flattened
  const lesson = byId['v1-aMat-2'];
  assert.deepEqual([lesson.instructionDe, lesson.instructionId, lesson.showGerman], ['Ziel der Stunde', 'Tujuan pelajaran', true]);
  assert.deepEqual(lesson.explainerSteps, [
    { heading: 'Erster Schritt', detail: 'Langkah pertama' },
    { heading: 'Nur Deutsch', detail: '' },
    { heading: 'Szene eins', detail: 'Adegan satu\nEinleitung\nPengantar\nA: Hallo!\nB: Tschüss' },
    { heading: 'Eine Notiz', detail: 'Sebuah catatan' },
  ]);
  assert.deepEqual([byId['v1-aMat-10'].mediaUrl, byId['v1-aMat-10'].instructionDe], ['https://example.test/video.mp4', 'Ein Video']);
  assert.equal(byId['v1-aMat-4'].linkUrl, 'https://example.test/sumber');
  assert.equal(byId['v1-aMat-1'].bodyText, 'Isi materi dari dosen');
  // one imported version entry, so the lecturer can restore it and a later run can tell the importer's own output from an edit
  const versions = row.versions as Array<{ id: string; elements: unknown[]; activities?: unknown[] }>;
  assert.deepEqual(versions.map((v) => v.id), [IMPORT_VERSION_ID]);
  assert.equal(versions[0].elements.length, elements.length);

  // other classes: sc11 has content too, sc1 (no usable content) keeps the stage 3 placeholders
  const sc11 = await sessionElements('v1-sc11');
  assert.deepEqual(sc11.elements.map((e) => e.type), ['text', 'read_confirm', 'text', 'reflection']);
  const sc1 = await sessionElements('v1-sc1');
  assert.ok(sc1.elements.every((e) => e.id.endsWith('-el')));
});

test('live content: points add up to exactly 100 and are spread over the scored activities', async () => {
  await importedState();
  const { elements } = await sessionElements();
  const pts = Object.fromEntries(elements.filter((e) => e.points > 0).map((e) => [e.id, e.points]));
  assert.deepEqual(pts, {
    'v1-aQuiz-100': 33, 'v1-aQuiz-101': 17, // quiz share 50, split by the v1 question points 2:1
    'v1-aWs-100': 11, 'v1-aWs-101': 17, 'v1-aWs-102': 6, 'v1-aWs-104': 11, 'v1-aWs-105': 5, // worksheet share 50, split by the v1 key points 2:3:1:2:1
  });
  // unkeyed items, the reference item, free-text writing elements, the plain assignment and the ungraded keyed worksheet get nothing
  assert.equal(computeLiveSessionMaxPoints(elements), 100);
  assert.equal(Object.values(pts).reduce((a, b) => a + b, 0), 100);
  assert.ok(elements.filter((e) => e.type === 'mcq' && e.correctOptionIndex === undefined).every((e) => e.points === 0), 'an mcq without a key is never auto-scored');
  assert.ok(elements.filter((e) => e.activityId === 'v1-aUng' || e.activityId === 'v1-aPlain').every((e) => e.points === 0), 'an ungraded worksheet and a plain assignment (v1 never scores it) get no points');
  const sc11 = await sessionElements('v1-sc11');
  assert.ok(sc11.elements.every((e) => e.points === 0), 'a class with nothing to score keeps all points at 0');
});

test('live results: answers per element type, submitted only when a complete attempt exists, expired attempts stay unsubmitted', async () => {
  const run = await importedState();
  const a1 = await attemptOf('v1-stud1');
  assert.deepEqual(a1.answers, {
    'v1-aQuiz-100': 1, 'v1-aQuiz-101': 1, // quiz q0, q1 -> option index
    'v1-aWs-100': 1, // select answered with the option text "die"
    'v1-aWs-104': 2, // option text "C" (a single-letter option)
    'v1-aWs-105': 1, // "  nein " matches "Nein" trimmed and case-insensitively
    'v1-aWs-107': 1, // "b" matches no option text: falls back to the letter -> index rule
    'v1-aWs-101': 'Mein Satz', 'v1-aWs-102': 'freie Antwort', // text answers as strings
    'v1-aWs-900': 'tidak punya elemen', // the worksheet's free text has its own writing element
    'v1-aPlain-900': 'Paragraf saya', // `text` -> the writing element; acknowledged:false is not an answer
    'v1-aMat-900': true, // acknowledged -> read_confirm
    'v1-aMat-901': 'catatan siswa', // material note -> writing element
    'v1-aExit-100': 'Eine Antwort', 'v1-aExit-900': 'Refleksi saya', // worksheet text + `text` -> reflection
    'v1-aUng-100': 'x', 'v1-aUng-900': 'bebas', // an ungraded keyed worksheet still keeps its answers
  });
  assert.equal(a1.revision, 3, 'the highest v1 revision');
  assert.equal(a1.submittedAt, '2026-03-16T03:26:00.000Z', 'finalizedAt of the latest complete attempt');
  assert.equal(a1.score, 75, 'mean of 66.67 and 83.33: the quiz and the keyed worksheet; the plain assignment (v1 never scores it), the ungraded worksheet and the unscored kinds are left out');
  assert.equal(a1.gradedAt?.toISOString(), '2026-03-16T03:10:00.000Z');
  assert.equal(a1.feedback, null);
  assert.equal(a1.checkedInAt, '2026-03-16T02:05:00.000Z', 'check-in from stage 3 is kept');

  const a2 = await attemptOf('v1-stud2');
  assert.deepEqual(a2.answers, { 'v1-aQuiz-100': 0 }, 'q1 is out of range and dropped; the bad json attempt gives nothing');
  assert.equal(a2.submittedAt, null, 'expired and incomplete attempts keep their answers but stay unsubmitted');
  assert.equal(a2.revision, 5);
  assert.equal(a2.score, 100, 'only the quiz is scored for this student (expired attempts still count with their v1 score)');

  const a5 = await attemptOf('v1-stud5');
  assert.equal(a5.score, 100, 'a v1 percent of 130 on the keyed worksheet is clamped');
  assert.equal(a5.submittedAt, '2026-03-16T03:06:00.000Z');
  assert.deepEqual(a5.answers, { 'v1-aWs-100': 1, 'v1-aExit-900': 'Hanya refleksi', 'v1-aPlain-900': 'x' });

  const sc11 = await attemptOf('v1-stud1', 'v1-sc11');
  assert.deepEqual([sc11.answers, sc11.score, sc11.submittedAt], [{ 'v1-bMat-900': true }, null, '2026-03-23T03:00:00.000Z'], 'nothing to score: no score is invented');

  // no score above the session maximum, and answers pass the v2 answer checks
  const { elements } = await sessionElements();
  for (const s of ['v1-stud1', 'v1-stud2', 'v1-stud5']) {
    const a = await attemptOf(s);
    assert.ok((a.score ?? 0) <= computeLiveSessionMaxPoints(elements));
    assert.notEqual(liveAnswerIssue(elements, a.answers as Record<string, unknown>), 'too_long');
  }
  // the v2 auto-scorer is consistent with the quiz key (stud1 answered both questions with the keyed options? q0=1 is keyed, q1=1 is not)
  assert.equal(scoreLiveAnswers(elements.filter((e) => e.activityId === 'v1-aQuiz'), a1.answers as Record<string, unknown>), 33);

  const r = t(run, 'scheduled_activity_attempts');
  assert.deepEqual([r.read, r.updated, r.unchanged], [20, 14, 0]);
  assert.deepEqual(counts(r.skipped), {
    class_has_no_content: 1, student_not_checked_in: 1, student_not_imported: 1, activity_missing_in_v1: 1, class_missing_in_v1: 1, student_unresolved: 1,
  });
  const sum = run.liveContent!;
  assert.deepEqual([sum.attempts.filled, sum.scoresSet, sum.activityScoresAveraged], [4, 3, 2 + 1 + 1]);
  assert.equal(sum.sessionsScored, 1);
  assert.equal(sum.sessionsWithoutScorable, 1);
  assert.deepEqual(sum.answersDropped, {
    quiz_question_not_imported: 1, quiz_answer_unknown_question: 1, select_letter_out_of_range: 2, select_value_invalid: 1, response_unknown_item: 1,
    text_no_target_element: 1, quiz_answer_out_of_range: 1, answers_unparsable: 1,
  });
});

test('live content report: counts and reason codes for what was created and what was dropped', async () => {
  const run = await importedState();
  const s = run.liveContent!;
  assert.deepEqual([s.sessions.considered, s.sessions.written, s.sessions.unchanged], [4, 2, 0]);
  assert.deepEqual(s.elementsCreated, { text: 9, link_file: 4, image: 1, mcq: 9, short_answer: 5, writing: 4, explainer: 1, video: 2, read_confirm: 2, reflection: 2 });
  assert.deepEqual(s.contentDropped, {
    quiz_source_dropped: 1, quiz_question_without_options: 1, file_not_imported: 1, select_without_options_as_short_answer: 1, worksheet_image_file_not_imported: 1,
    lesson_scene_sentence_dropped: 1, lesson_card_tone_dropped: 1, lesson_video_note_dropped: 1, lesson_source_dropped: 1, before_lesson_videos_dropped: 1,
    video_src_not_absolute_url: 2, video_poster_dropped: 2, worksheet_blocks_dropped: 1, worksheet_block_prompt_dropped: 1, activity_without_content: 1, activity_kind_unknown: 1,
  });
  assert.deepEqual(s.worksheetKeys, {
    mcq_keyed: 3, short_answer_keyed: 3, reference: 1, items_without_key: 5, key_multiple_accepted: 2, key_no_option_match: 1, key_reference_on_select_ignored: 1, key_item_unknown: 1,
  });
  const text = renderReport(run);
  assert.match(text, /worksheet answer keys: .*mcq_keyed=3/);
  assert.match(text, /== live class content and results \(stage 5\)/);
  assert.match(text, /sessions: considered 4, written 2/);
  assert.match(text, /scores set: 3 \(from 4 v1 activity scores\)/);
  // the content columns are now mapped; only the three without a v2 field are listed
  assert.deepEqual(Object.fromEntries(run.unmappedFields.find((u) => u.table === 'scheduled_class_activities')?.fields.map((f) => [f.field, f.rows]) ?? []), { required: 3, cpmks: 1 });
  const flat = Object.fromEntries(run.notImported.flatMap((g) => g.tables.map((x) => [x.table, x.rows])));
  assert.equal(flat.scheduled_activity_attempts, undefined, 'activity attempts are handled when liveresults runs');
  assert.ok(flat.scheduled_assessments !== undefined && flat.scheduled_grading_settings !== undefined);
});

test('live content: a session whose files were not imported yet gets them on a later run, answers stay put', async () => {
  await importedState(false);
  const before = await sessionElements();
  assert.ok(!before.elements.some((e) => e.id === 'v1-aQuiz-20'));
  const a1 = await attemptOf('v1-stud1');
  await addImportedFile();
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
  assert.equal(run.ok, true);
  const c = t(run, 'scheduled_class_activities (content)');
  assert.equal(c.updated, 1, 'the importer regenerates its own untouched output');
  const after = await sessionElements();
  assert.ok(after.elements.some((e) => e.id === 'v1-aQuiz-20'));
  assert.equal(JSON.stringify(after.elements.filter((e) => e.id === 'v1-aQuiz-100')), JSON.stringify(before.elements.filter((e) => e.id === 'v1-aQuiz-100')), 'ids and content of the other elements are stable');
  assert.equal(((after.row.versions ?? []) as Array<{ id: string }>).length, 1);
  assert.deepEqual((await attemptOf('v1-stud1')).answers, a1.answers);
  assert.equal(t(run, 'scheduled_activity_attempts').updated, 0);
});

test('files in the v2 trash or not imported are dropped and counted, never linked', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: BASE });
  await getDb().insert(courseFiles).values({ id: 'v1-fl1', courseId: 'v1-crs1', name: 'Panduan.pdf', kind: 'pdf', size: '2 KB', sizeBytes: 2048, uploadedAt: 'Mar 1, 2026', tags: [], versions: [], trashed: true, deletedAt: new Date() });
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
  assert.equal(run.ok, true);
  const drops = run.liveContent!.contentDropped;
  assert.ok(drops.file_in_trash >= 3 && drops.worksheet_image_file_in_trash === 1 && drops.worksheet_image_file_not_imported === 1, JSON.stringify(drops));
  const { elements } = await sessionElements();
  assert.ok(!elements.some((e) => e.type === 'image' || e.linkUrl?.startsWith('/api/files/')));
});

test('live stage 5 is idempotent: a second commit changes nothing, a stage 3 re-run keeps the content', async () => {
  await importedState();
  const first = await dump();
  const second = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
  assert.equal(second.ok, true);
  assert.equal(noChange(second), true);
  assert.equal(t(second, 'scheduled_class_activities (content)').unchanged, 2);
  assert.equal(t(second, 'scheduled_activity_attempts').unchanged, 14);
  assert.equal(second.liveContent!.attempts.filled, 0);
  assert.equal(await dump(), first);
  const third = await runImport({ snapshotPath: snapshot, commit: true, stages: parseStageList(['3']).stages });
  assert.equal(noChange(third), true);
  assert.equal(await dump(), first);
});

test('live stage 5 never overwrites what was edited in v2', async () => {
  await importedState();
  const db = getDb();
  // 1. a lecturer added an element to sc10 (non v1- id); another edited the id-stable content of sc11
  const sc10 = await sessionElements();
  await db.update(liveSessions).set({ elements: [...sc10.elements, { id: 'el-lecturer', activityId: 'v1-aQuiz', type: 'text', title: 'Mine', instruction: '', instructionDe: '', showGerman: false, points: 0, bodyText: 'added in v2' }] }).where(eq(liveSessions.id, 'v1-sc10'));
  const sc11 = await sessionElements('v1-sc11');
  const edited = sc11.elements.map((e) => (e.type === 'text' ? { ...e, bodyText: 'fixed in v2' } : e));
  await db.update(liveSessions).set({ elements: edited }).where(eq(liveSessions.id, 'v1-sc11'));
  // 2. a student answered again in v2 / a lecturer regraded
  await db.update(liveAttempts).set({ score: 12, feedback: 'regraded in v2' }).where(sql`${liveAttempts.sessionId} = 'v1-sc10' AND ${liveAttempts.studentId} = 'v1-stud1'`);
  const before = await dump();
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
  assert.equal(run.ok, true);
  assert.equal(noChange(run), true);
  const c = t(run, 'scheduled_class_activities (content)');
  assert.deepEqual(counts(c.skipped).session_edited_in_v2, 2);
  assert.equal(c.updated, 0);
  assert.equal(await dump(), before, 'nothing changed');
  assert.equal(counts(t(run, 'scheduled_activity_attempts').skipped).session_edited_in_v2, 18, 'every attempt row of an edited session is skipped');

  // 3. a session that is still the importer's own output but whose attempt a lecturer regraded
  await importedState();
  await db.update(liveAttempts).set({ score: 12, feedback: 'regraded in v2' }).where(sql`${liveAttempts.sessionId} = 'v1-sc10' AND ${liveAttempts.studentId} = 'v1-stud1'`);
  await db.update(liveAttempts).set({ answers: {}, revision: 0, score: null, submittedAt: null, gradedAt: null }).where(sql`${liveAttempts.sessionId} = 'v1-sc10' AND ${liveAttempts.studentId} = 'v1-stud2'`);
  const run2 = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
  assert.equal(counts(t(run2, 'scheduled_activity_attempts').skipped).attempt_changed_in_v2, 6, 'six v1 attempt rows of the regraded student are left alone');
  assert.equal((await attemptOf('v1-stud1')).score, 12);
  assert.equal((await attemptOf('v1-stud1')).feedback, 'regraded in v2');
  // an attempt that is still the untouched stage 3 check-in is filled (it was reset to that state above)
  assert.equal((await attemptOf('v1-stud2')).score, 100);
});

test('re-running over sessions imported by the previous version of stage 5 rewrites them and refreshes only untouched attempts', async () => {
  await importedState();
  const db = getDb();
  const fresh = await sessionElements();
  // the previous version: no answer keys on the worksheet and no points there; its import version entry matches what it wrote
  const old = fresh.elements.map((e) => {
    if (e.activityId !== 'v1-aWs') return e;
    const { correctOptionIndex: _c, answerKeyText: _k, explanation: _x, ...rest } = e;
    return { ...rest, points: 0 };
  });
  const versions = (fresh.row.versions as Array<Record<string, unknown>>).map((v) => ({ ...v, elements: old }));
  await db.update(liveSessions).set({ elements: old, versions }).where(eq(liveSessions.id, 'v1-sc10'));
  const where = (student: string) => sql`${liveAttempts.sessionId} = 'v1-sc10' AND ${liveAttempts.studentId} = ${student}`;
  // an older score that the importer wrote (timestamps untouched: still the v1 era), and a score regraded in v2 after the import
  await db.update(liveAttempts).set({ score: 80 }).where(where('v1-stud1'));
  await db.update(liveAttempts).set({ score: 12, feedback: 'regraded', gradedAt: new Date(), updatedAt: new Date() }).where(where('v1-stud2'));
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
  assert.equal(run.ok, true, renderReport(run));
  const c = t(run, 'scheduled_class_activities (content)');
  assert.deepEqual([c.updated, c.unchanged, c.skippedTotal], [1, 1, 2], 'sc10 is rewritten, sc11 is already current');
  const after = await sessionElements();
  assert.equal(JSON.stringify(after.elements), JSON.stringify(fresh.elements), 'the current mapping is back, keys and points included');
  assert.deepEqual((after.row.versions as Array<{ id: string }>).map((v) => v.id), [IMPORT_VERSION_ID]);
  assert.equal((await attemptOf('v1-stud1')).score, 75, 'an attempt the importer wrote and nobody touched is refreshed');
  const stud2 = await attemptOf('v1-stud2');
  assert.deepEqual([stud2.score, stud2.feedback], [12, 'regraded'], 'a grade given in v2 is kept');
  assert.equal(counts(t(run, 'scheduled_activity_attempts').skipped).attempt_changed_in_v2, 4);
  // and a third run changes nothing
  const before = await dump();
  assert.equal(noChange(await runImport({ snapshotPath: snapshot, commit: true, stages: S5 })), true);
  assert.equal(await dump(), before);
});

test('live results alone need the content: without it nothing is written and the reason is reported', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: BASE });
  const run = await runImport({ snapshotPath: snapshot, commit: true, stages: ['liveresults'] });
  assert.equal(run.ok, true);
  assert.equal(counts(t(run, 'scheduled_activity_attempts').skipped).session_content_not_imported, 18);
  assert.ok((await getDb().select().from(liveAttempts)).every((a) => a.submittedAt === null && a.score === null));
  // content only: elements are written, attempts untouched
  const content = await runImport({ snapshotPath: snapshot, commit: true, stages: ['livecontent'] });
  assert.equal(content.tables.some((x) => x.stage === 'liveresults'), false);
  assert.ok((await sessionElements()).elements.some((e) => e.id === 'v1-aQuiz-100'));
  assert.ok((await getDb().select().from(liveAttempts)).every((a) => a.submittedAt === null && a.score === null));
  // and then results complete it
  const results = await runImport({ snapshotPath: snapshot, commit: true, stages: ['liveresults'] });
  assert.equal(results.ok, true);
  assert.equal((await attemptOf('v1-stud1')).score, 75);
});

test('imported elements pass the v2 builder save validation, the builder shows them grouped, only the missing mcq keys are flagged', async () => {
  await importedState();
  for (const id of ['v1-sc10', 'v1-sc11']) {
    const { elements, activities } = await sessionElements(id);
    // the PATCH /api/live-sessions/:id/elements route: validateBuilderText, then validateActivities, then the normalizers
    assert.equal(validateBuilderText(elements), null);
    const check = validateActivities(elements, activities);
    assert.deepEqual([check.ok, check.error, check.blankTitleActivityIds], [true, null, []]);
    assert.equal(JSON.stringify(normalizeElementActivityIds(elements)), JSON.stringify(elements), 'ids need no normalizing');
    assert.equal(JSON.stringify(normalizeActivitiesMeta(activities)), JSON.stringify(activities));
    assert.equal(new Set(elements.map((e) => e.id)).size, elements.length, 'element ids are unique');
    // every element is in a group of the session activities, in activity order
    const order = activities.map((a) => a.id);
    assert.ok(elements.every((e) => e.activityId && order.includes(e.activityId)));
    assert.deepEqual([...new Set(elements.map((e) => e.activityId))], order.filter((id) => elements.some((e) => e.activityId === id)));
    // the publish checks of the builder: the only thing left for a lecturer is the answer key of imported worksheet choices
    const issues = checkPublishIssues(elements as never, activities);
    const flagged = issues.mustFix.filter((i) => i.code !== 'activityEmpty');
    assert.ok(flagged.every((i) => i.code === 'mcqAnswerMissing'), JSON.stringify(flagged));
    if (id === 'v1-sc10') assert.deepEqual(flagged.map((i) => i.elementId), ['v1-aWs-103', 'v1-aWs-106', 'v1-aWs-107', 'v1-aWs-108'], 'keyed items (100, 104, 105) now pass the builder check; the unkeyed ones are still flagged');
    else assert.deepEqual(flagged, []);
    for (const e of elements.filter((x) => x.type === 'image' || x.type === 'link_file')) {
      assert.ok(!issues.mustFix.some((i) => i.elementId === e.id), `${e.id} passes the builder check`);
      if (e.id.startsWith('v1-aWs') || e.id.startsWith('v1-aQuiz')) assert.match(e.mediaUrl ?? e.linkUrl ?? '', /^\/api\/files\/v1-fl1\/download$/);
    }
    for (const e of elements) {
      assert.ok(e.title.length > 0 && e.title.length <= 500);
      if (e.type === 'mcq') assert.ok((e.options?.length ?? 0) > 0);
    }
  }
  // the student view still hides the answer key
  const session = await (await import('../repositories/liveSessionsRepo.ts')).getLiveSessionByIdFormatted('v1-sc10', { studentId: 'v1-stud1' });
  assert.ok(session && session.elements.length > 10);
  assert.ok(session.elements.every((e) => e.correctOptionIndex === undefined || (session.resultsReleasedAt && session.status === 'completed')));
});

test('planning: limits, unknown shapes and an empty snapshot never throw', () => {
  const rows = Array.from({ length: 3 }, (_, i) => ({ id: `x${i}`, title: '', minutes: 'abc', position: i, kind: 'weird', snapshot: i === 1 ? 'not json' : JSON.stringify({ worksheet: { items: Array.from({ length: 300 }, (_, k) => ({ id: `k${k}`, prompt: 'p', type: 'text' })) } }), materials: '[' }));
  const plan = buildSessionPlan(rows, { files: () => ({ ok: false, reason: 'file_not_imported' }), ungraded: () => false, hasText: () => false });
  assert.equal(plan.elements.length, 500, 'builder limit of 500 elements');
  assert.ok(plan.drops.elements_over_limit_dropped >= 100);
  assert.equal(plan.activities[0].title, 'Activity 1');
  const empty = buildSessionPlan([{ id: 'e', title: 'T', kind: 'material', snapshot: null, materials: '[]' }], { files: () => ({ ok: false, reason: 'x' }), ungraded: () => false, hasText: () => false });
  assert.deepEqual(empty.elements.map((e) => e.type), ['read_confirm']);
  const m = mapActivityAnswers(plan.plans[0], '{"responses":{"k0":"hello","k1":5}}');
  assert.deepEqual(m.answers, { 'v1-x0-100': 'hello' });
  assert.equal(classifySession({ elements: [], activities: null, versions: [] }, { elements: plan.elements, activities: plan.activities }), 'edited', 'an emptied session is a lecturer edit');
});

test('planning: a worksheet assignment or material only gets a writing element when students wrote free text; select answers match option text first', () => {
  const row = (kind: string, snapshot: unknown) => [{ id: `k-${kind}`, title: 'T', kind, snapshot: JSON.stringify(snapshot), materials: '[]' }];
  const ws = { worksheet: { items: [{ id: 'a', prompt: 'p', type: 'select', options: ['A', 'B', 'Ja', 'Nein'] }, { id: 'b', prompt: 'q', type: 'text' }] } };
  const ctx = (hasText: boolean) => ({ files: () => ({ ok: false as const, reason: 'x' }), ungraded: () => false, hasText: () => hasText });
  const without = buildSessionPlan(row('assignment', ws), ctx(false));
  const withText = buildSessionPlan(row('assignment', ws), ctx(true));
  assert.deepEqual(without.elements.map((e) => e.type), ['mcq', 'short_answer']);
  assert.deepEqual(withText.elements.map((e) => [e.id, e.type]), [['v1-k-assignment-100', 'mcq'], ['v1-k-assignment-101', 'short_answer'], ['v1-k-assignment-900', 'writing']]);
  assert.deepEqual(buildSessionPlan(row('material', {}), ctx(true)).elements.map((e) => [e.id, e.type]), [['v1-k-material-900', 'read_confirm'], ['v1-k-material-901', 'writing']]);
  assert.deepEqual(buildSessionPlan(row('material', {}), ctx(false)).elements.map((e) => e.type), ['read_confirm']);
  assert.deepEqual(buildSessionPlan(row('exit_ticket', {}), ctx(true)).elements.map((e) => e.type), ['reflection'], 'an exit ticket already has its reflection');
  const plan = withText.plans[0];
  const map = (responses: Record<string, string>, text = '') => mapActivityAnswers(plan, JSON.stringify({ responses, text }));
  assert.deepEqual(map({ a: 'Nein' }).answers, { 'v1-k-assignment-100': 3 }, 'exact option text');
  assert.deepEqual(map({ a: 'B' }).answers, { 'v1-k-assignment-100': 1 }, 'a single-letter option equal to the value');
  assert.deepEqual(map({ a: ' ja ' }).answers, { 'v1-k-assignment-100': 2 }, 'trimmed and case-insensitive');
  assert.deepEqual(map({ a: 'c' }).answers, { 'v1-k-assignment-100': 2 }, 'no option text "c": letter position');
  assert.deepEqual(map({ a: 'e' }).dropped, { select_letter_out_of_range: 1 });
  assert.deepEqual(map({ a: 'other' }).dropped, { select_value_invalid: 1 });
  assert.deepEqual(map({}, 'free text').answers, { 'v1-k-assignment-900': 'free text' });
  assert.deepEqual(mapActivityAnswers(without.plans[0], JSON.stringify({ text: 'free text' })).dropped, { text_no_target_element: 1 });
});

test('stage 5 report text contains only ids, counts and reason codes', async () => {
  await reset();
  const text = renderReport(await importedStateText());
  const banned =
    /example\.test|laraslernen|S000\d|siti|budi|aminah|frage|wähle|mein satz|paragraf saya|refleksi|isi materi|teks pengantar|kuis sepuluh|lembar kerja|tugas menulis|tiket|kegiatan aneh|panduan|ziel der|tujuan|szene|adegan|hallo|gambar|latihan bebas|https?:/i;
  const hit = text.match(banned);
  assert.equal(hit, null, `report leaked: ${hit?.[0]}`);
  assert.match(text, /RESULT: OK/);
});

async function importedStateText(): Promise<ImportReport> {
  await runImport({ snapshotPath: snapshot, commit: true, stages: BASE });
  await addImportedFile();
  return runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
}

test('a failing stage 5 row is recorded by v1 id and rolls everything back by default', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, commit: true, stages: BASE });
  await getDb().execute(sql`ALTER TABLE live_attempts ADD CONSTRAINT zz_test_block5 CHECK (score IS NULL OR score <> 75)`);
  try {
    const before = await dump();
    const blocked = await runImport({ snapshotPath: snapshot, commit: true, stages: S5 });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.committed, false);
    assert.deepEqual(t(blocked, 'scheduled_activity_attempts').failed.map((f) => f.id), ['t1exit']);
    assert.match(t(blocked, 'scheduled_activity_attempts').failed[0].reason, /^db_error_/);
    assert.equal(blocked.stageFailures.liveresults, 1);
    assert.equal(await dump(), before);
  } finally {
    await getDb().execute(sql`ALTER TABLE live_attempts DROP CONSTRAINT IF EXISTS zz_test_block5`);
  }
});

test('CLI: stage 5 by number, dry-run by default, second commit changes nothing', () => {
  const cwd = path.resolve(import.meta.dirname, '../..');
  const pg = path.join(dir, 'cli-pg5');
  const run = (args: string[]) =>
    spawnSync('npx', ['tsx', 'scripts/import-v1/run.ts', ...args], {
      cwd,
      env: { ...process.env, NODE_ENV: 'test', PGLITE_DATA_DIR: pg, DATABASE_URL: '' },
      encoding: 'utf8',
      timeout: 180_000,
    });
  const dry = run(['--snapshot', snapshot, '--stages', '1,2,3,5']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /dry-run \(rolled back/);
  assert.match(dry.stdout, /stages: users, courses, sections, enrollments, weeklyplan, assignments, submissions, attendance, sectionmap, gradebook, live, livecontent, liveresults/);
  assert.match(dry.stdout, /== live class content and results \(stage 5\)/);
  const live = run(['--snapshot', snapshot, '--stages', '1,2,3,5', '--commit']);
  assert.equal(live.status, 0, live.stderr);
  assert.match(live.stdout, /COMMITTED/);
  assert.match(live.stdout, /scores set: 3/);
  const again = run(['--snapshot', snapshot, '--stages', '5', '--commit']);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /stages: livecontent, liveresults/);
  assert.doesNotMatch(again.stdout, /inserted [1-9]/);
  assert.doesNotMatch(again.stdout, /updated [1-9]/);
  assert.match(again.stdout, /RESULT: OK/);
  // the default run still stops after stage 2
  const def = run(['--snapshot', snapshot]);
  assert.equal(def.status, 0, def.stderr);
  assert.doesNotMatch(def.stdout, /stage: (livecontent|liveresults|live)/);
});

