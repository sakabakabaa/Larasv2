import test from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { ActivityElement } from '../../src/types/lms';
import {
  MAX_SINGLE_ELEMENT_ANSWER_CHARS,
  scoreInteractiveAssignment,
} from '../../src/shared/interactiveAssignment';

async function apiJson(
  baseUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: Record<string, any> }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, data };
}

test('Interactive assignments: validation, drafts, revisions, auto-scoring, pre-release masking, and plain parity', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }] =
    await Promise.all([
      import('../../server.ts'),
      import('../db/client.ts'),
      import('../db/schema.ts'),
      import('../repositories/sessionsRepo.ts'),
    ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  await db.insert(schema.users).values([
    {
      id: 'ia-lec',
      role: 'dosen',
      name: 'Prof. Interaktiv',
      email: 'ia-lec@example.test',
      initials: 'PI',
    },
    {
      id: 'ia-stu-1',
      role: 'mahasiswa',
      name: 'Maya Test',
      email: 'ia-stu-1@example.test',
      nim: '230610991',
      initials: 'MT',
    },
    {
      id: 'ia-stu-2',
      role: 'mahasiswa',
      name: 'Budi Unenrolled',
      email: 'ia-stu-2@example.test',
      nim: '230610992',
      initials: 'BU',
    },
  ]);

  await db.insert(schema.courses).values({
    id: 'ia-course-1',
    lecturerId: 'ia-lec',
    code: 'DAF 101',
    title: 'Deutsch als Fremdsprache A1',
    instructor: 'Prof. Interaktiv',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: {
      enabled: true,
      dailyMessageLimit: 20,
      usedToday: 0,
      hintsOnly: true,
      allowedFeatures: ['assistant'],
    },
  });

  await db.insert(schema.enrollments).values({
    id: 'ia-enr-1',
    courseId: 'ia-course-1',
    studentId: 'ia-stu-1',
  });

  const autoOnlyElements: ActivityElement[] = [
    {
      id: 'el-intro',
      type: 'text',
      title: 'Hinweise',
      instruction: 'Bitte alle Aufgaben loesen.',
      instructionDe: 'Bitte alle Aufgaben loesen.',
      showGerman: true,
      points: 0,
    },
    {
      id: 'el-mcq',
      type: 'mcq',
      title: 'Uhrzeit',
      instruction: 'Pilih jam yang tepat.',
      instructionDe: 'Wie spaet ist es?',
      showGerman: true,
      options: ['16:00', '16:15', '16:30'],
      correctOptionIndex: 1,
      explanation: 'Viertel nach vier ist 16:15.',
      points: 25,
    },
    {
      id: 'el-gap',
      type: 'gap_fill',
      title: 'Verb konjugieren',
      instruction: 'Lengkapi kata kerja berikut.',
      instructionDe: 'Ergaenzen Sie die Verben.',
      showGerman: true,
      gapTemplate: 'Ich ___ aus Indonesien und ___ Deutsch.',
      gapAnswers: ['komme', 'lerne'],
      points: 25,
    },
    {
      id: 'el-pair',
      type: 'pair_match',
      title: 'Woerter zuordnen',
      instruction: 'Pasangkan kosakata.',
      instructionDe: 'Ordnen Sie die Woerter zu.',
      showGerman: true,
      pairs: [
        { left: 'der Bahnhof', right: 'Stasiun kereta' },
        { left: 'die Fahrkarte', right: 'Tiket perjalanan' },
      ],
      points: 25,
    },
    {
      id: 'el-sort',
      type: 'sort_list',
      title: 'Richtig oder Falsch',
      instruction: 'Tentukan benar atau salah.',
      instructionDe: 'Richtig oder falsch?',
      showGerman: true,
      sortItems: ['Berlin ist die Hauptstadt.', 'Wien liegt in der Schweiz.'],
      answerKeyText: 'JA, NEIN',
      points: 25,
    },
  ];

  const mixedElements: ActivityElement[] = [
    {
      id: 'mx-mcq',
      type: 'mcq',
      title: 'Artikel',
      instruction: 'Pilih artikel yang benar.',
      instructionDe: 'Waehlen Sie den richtigen Artikel.',
      showGerman: true,
      options: ['der', 'die', 'das'],
      correctOptionIndex: 0,
      explanation: 'Tisch ist maskulin.',
      points: 20,
    },
    {
      id: 'mx-short',
      type: 'short_answer',
      title: 'Uhrzeit schreiben',
      instruction: 'Tulis jam dalam format angka.',
      instructionDe: 'Schreiben Sie die Uhrzeit.',
      showGerman: true,
      answerKeyText: '16:15',
      points: 30,
    },
    {
      id: 'mx-writing',
      type: 'writing',
      title: 'Kurzer Absatz',
      instruction: 'Tulis paragraf singkat.',
      instructionDe: 'Schreiben Sie einen kurzen Absatz.',
      showGerman: true,
      answerKeyText: 'Mein Tagesablauf beginnt um 7 Uhr.',
      points: 50,
    },
  ];

  await db.insert(schema.assignments).values([
    {
      id: 'ia-asg-auto',
      courseId: 'ia-course-1',
      title: 'Auto-gradable Quiz',
      category: 'Assignments',
      dueDate: '2030-06-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 3,
      publicToken: 'ia-pub-auto',
      published: true,
      brief: 'Complete all interactive objective blocks.',
      instructions: ['Read carefully.'],
      rubric: [{ id: 'r-auto-1', title: 'Accuracy', maxPoints: 100, levels: [] }],
      attachments: [],
      commonErrors: [],
      elements: autoOnlyElements,
      versions: [
        {
          id: 'v-secret',
          label: 'Initial with keys',
          savedAt: now.toISOString(),
          savedBy: 'Prof. Interaktiv',
          elements: autoOnlyElements,
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ia-asg-mixed',
      courseId: 'ia-course-1',
      title: 'Mixed Interactive Assignment',
      category: 'Assignments',
      dueDate: '2030-06-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 3,
      publicToken: 'ia-pub-mixed',
      published: true,
      brief: 'Answer MCQ and open-ended questions.',
      instructions: [],
      rubric: [
        { id: 'r-mx-1', title: 'Objective', maxPoints: 20, levels: [] },
        { id: 'r-mx-2', title: 'Writing', maxPoints: 80, levels: [] },
      ],
      attachments: [],
      commonErrors: [],
      elements: mixedElements,
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ia-asg-plain',
      courseId: 'ia-course-1',
      title: 'Plain Essay Assignment',
      category: 'Assignments',
      dueDate: '2030-06-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 3,
      publicToken: 'ia-pub-plain',
      published: true,
      brief: 'Write a short essay.',
      instructions: [],
      rubric: [{ id: 'r-pl-1', title: 'Content', maxPoints: 100, levels: [] }],
      attachments: [],
      commonErrors: [],
      elements: [],
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const lecSession = await createSession('ia-lec');
  const stuSession = await createSession('ia-stu-1');
  const unenrolledSession = await createSession('ia-stu-2');

  let server: Server | null = null;
  try {
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Pre-release masking on bootstrap and public token endpoint
    const preBoot = await apiJson(baseUrl, '/api/workspace', { token: stuSession.token });
    assert.equal(preBoot.status, 200);
    const bootAuto = preBoot.data.assignments.find((a: any) => a.id === 'ia-asg-auto');
    assert.ok(bootAuto);
    assert.equal(bootAuto.versions, undefined, 'versions must be stripped for students before release');
    const bootMcq = bootAuto.elements.find((e: any) => e.id === 'el-mcq');
    const bootGap = bootAuto.elements.find((e: any) => e.id === 'el-gap');
    const bootPair = bootAuto.elements.find((e: any) => e.id === 'el-pair');
    const bootSort = bootAuto.elements.find((e: any) => e.id === 'el-sort');
    assert.equal(bootMcq.correctOptionIndex, undefined);
    assert.equal(bootMcq.explanation, undefined);
    assert.equal(bootGap.gapAnswers, undefined);
    assert.equal(bootSort.answerKeyText, undefined);
    assert.notEqual(
      bootPair.pairs[0].right,
      'Stasiun kereta',
      'pair_match right column must be decoupled before release'
    );

    const pubRes = await apiJson(baseUrl, '/api/public/assignments/ia-pub-auto');
    assert.equal(pubRes.status, 200);
    const pubMcq = pubRes.data.assignment.elements.find((e: any) => e.id === 'el-mcq');
    assert.equal(pubMcq.correctOptionIndex, undefined);
    assert.equal(pubRes.data.assignment.versions, undefined);

    // 2. Unenrolled student cannot save draft or submit
    const unenrolledDraft = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/draft', {
      method: 'PUT',
      token: unenrolledSession.token,
      body: { elementAnswers: { 'el-mcq': 1 } },
    });
    assert.equal(unenrolledDraft.status, 403);

    // 3. Draft autosave: accepts partial answers and restores on bootstrap
    const draftRes = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/draft', {
      method: 'PUT',
      token: stuSession.token,
      body: { elementAnswers: { 'el-mcq': 1 } },
    });
    assert.equal(draftRes.status, 200);
    assert.ok(typeof draftRes.data.draftSavedAt === 'string');
    assert.deepEqual(draftRes.data.submission.draftAnswers, { 'el-mcq': 1 });

    const bootWithDraft = await apiJson(baseUrl, '/api/workspace', { token: stuSession.token });
    const draftSub = bootWithDraft.data.submissions.find(
      (s: any) => s.assignmentId === 'ia-asg-auto'
    );
    assert.ok(draftSub);
    assert.deepEqual(draftSub.draftAnswers, { 'el-mcq': 1 });
    assert.ok(draftSub.draftSavedAt);

    // 4. Validation errors (400): non-object, unknown element, wrong types, oversized, required missing
    const nonObj = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', elementAnswers: ['not', 'an', 'object'] },
    });
    assert.equal(nonObj.status, 400);
    assert.equal(nonObj.data.code, 'invalid_object');

    const unknownEl = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', elementAnswers: { 'does-not-exist': 'abc' } },
    });
    assert.equal(unknownEl.status, 400);
    assert.equal(unknownEl.data.code, 'unknown_element');

    const staticBlockAnswer = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', elementAnswers: { 'el-intro': 'hi' } },
    });
    assert.equal(staticBlockAnswer.status, 400);
    assert.equal(staticBlockAnswer.data.code, 'invalid_answer_type');

    const wrongMcqType = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', elementAnswers: { 'el-mcq': 'B' } },
    });
    assert.equal(wrongMcqType.status, 400);
    assert.equal(wrongMcqType.data.code, 'invalid_answer_type');

    const wrongPairKey = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/submit', {
      method: 'POST',
      token: stuSession.token,
      body: {
        mode: 'typed',
        elementAnswers: { 'el-pair': { 'unknown left': 'Stasiun kereta' } },
      },
    });
    assert.equal(wrongPairKey.status, 400);
    assert.equal(wrongPairKey.data.code, 'invalid_answer_type');

    const oversized = await apiJson(baseUrl, '/api/assignments/ia-asg-mixed/submit', {
      method: 'POST',
      token: stuSession.token,
      body: {
        mode: 'typed',
        elementAnswers: {
          'mx-mcq': 0,
          'mx-short': '16:15',
          'mx-writing': 'x'.repeat(MAX_SINGLE_ELEMENT_ANSWER_CHARS + 50),
        },
      },
    });
    assert.equal(oversized.status, 400);
    assert.equal(oversized.data.code, 'answer_too_long');

    const missingReq = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/submit', {
      method: 'POST',
      token: stuSession.token,
      body: {
        mode: 'typed',
        elementAnswers: {
          'el-mcq': 1,
          // el-gap (Question 2) missing
          'el-pair': {
            'der Bahnhof': 'Stasiun kereta',
            'die Fahrkarte': 'Tiket perjalanan',
          },
          'el-sort': ['JA', 'NEIN'],
        },
      },
    });
    assert.equal(missingReq.status, 400);
    assert.equal(missingReq.data.code, 'required_missing');
    assert.equal(missingReq.data.questionNumber, 2);
    assert.equal(missingReq.data.elementId, 'el-gap');
    assert.match(String(missingReq.data.error), /Question 2 is not answered/i);

    // 5. Submit purely auto-gradable interactive assignment (partial score: 75/100)
    const rev1Answers = {
      'el-mcq': 1, // 25/25
      'el-gap': ['komme', 'wrong'], // 13/25 (round(1/2 * 25))
      'el-pair': {
        'der Bahnhof': 'Stasiun kereta',
        'die Fahrkarte': 'Tiket perjalanan',
      }, // 25/25
      'el-sort': ['JA', 'NEIN'], // 25/25
    };
    const autoSubRes = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', elementAnswers: rev1Answers },
    });
    assert.equal(autoSubRes.status, 200);
    // Student response must NOT leak unreleased score
    assert.equal(autoSubRes.data.submission.score, undefined);
    assert.equal(autoSubRes.data.submission.released, false);
    assert.deepEqual(autoSubRes.data.submission.elementAnswers, rev1Answers);
    assert.equal(autoSubRes.data.submission.draftAnswers, undefined);
    assert.equal(autoSubRes.data.submission.revisions.length, 1);
    assert.deepEqual(autoSubRes.data.submission.revisions[0].elementAnswers, rev1Answers);

    // Lecturer DOES see auto-graded score (75/100: 25 mcq + 0 gap + 25 pair + 25 sort) and status 'graded' (unreleased)
    const lecBoot1 = await apiJson(baseUrl, '/api/workspace', { token: lecSession.token });
    const lecAutoSub = lecBoot1.data.submissions.find(
      (s: any) => s.assignmentId === 'ia-asg-auto' && s.studentId === 'ia-stu-1'
    );
    assert.ok(lecAutoSub);
    assert.equal(lecAutoSub.status, 'graded');
    assert.equal(lecAutoSub.released, false);
    assert.equal(lecAutoSub.score, 75);

    // 6. Draft for revision 2 does NOT overwrite revision 1; submitting revision 2 keeps both revisions
    const rev2Draft = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/draft', {
      method: 'PUT',
      token: stuSession.token,
      body: { elementAnswers: { 'el-mcq': 0 } },
    });
    assert.equal(rev2Draft.status, 200);
    assert.deepEqual(rev2Draft.data.submission.elementAnswers, rev1Answers);
    assert.deepEqual(rev2Draft.data.submission.draftAnswers, { 'el-mcq': 0 });

    const rev2Answers = {
      'el-mcq': 1,
      'el-gap': ['komme', 'lerne'],
      'el-pair': {
        'der Bahnhof': 'Stasiun kereta',
        'die Fahrkarte': 'Tiket perjalanan',
      },
      'el-sort': ['JA', 'NEIN'],
    };
    const rev2Submit = await apiJson(baseUrl, '/api/assignments/ia-asg-auto/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', elementAnswers: rev2Answers },
    });
    assert.equal(rev2Submit.status, 200);
    assert.equal(rev2Submit.data.submission.revisions.length, 2);
    assert.deepEqual(rev2Submit.data.submission.revisions[0].elementAnswers, rev1Answers);
    assert.deepEqual(rev2Submit.data.submission.revisions[1].elementAnswers, rev2Answers);
    assert.equal(rev2Submit.data.submission.draftAnswers, undefined);

    // Lecturer sees updated auto-score 100/100 before release
    const lecBoot2 = await apiJson(baseUrl, '/api/workspace', { token: lecSession.token });
    const lecAutoSub2 = lecBoot2.data.submissions.find(
      (s: any) => s.assignmentId === 'ia-asg-auto' && s.studentId === 'ia-stu-1'
    );
    assert.equal(lecAutoSub2.score, 100);
    assert.equal(lecAutoSub2.status, 'graded');
    assert.equal(lecAutoSub2.released, false);

    // Student still cannot see score or answer keys before release
    const preReleaseBoot = await apiJson(baseUrl, '/api/workspace', { token: stuSession.token });
    const stuAutoPre = preReleaseBoot.data.submissions.find(
      (s: any) => s.assignmentId === 'ia-asg-auto'
    );
    assert.equal(stuAutoPre.score, undefined);
    const asgPre = preReleaseBoot.data.assignments.find((a: any) => a.id === 'ia-asg-auto');
    assert.equal(
      asgPre.elements.find((e: any) => e.id === 'el-mcq').correctOptionIndex,
      undefined
    );

    // Lecturer releases grade -> student now sees score and answer keys
    const releaseRes = await apiJson(baseUrl, `/api/submissions/${lecAutoSub2.id}/grade`, {
      method: 'POST',
      token: lecSession.token,
      body: {
        score: 100,
        rubricScores: { 'r-auto-1': 100 },
        feedback: 'Sehr gut!',
        releaseNow: true,
      },
    });
    assert.equal(releaseRes.status, 200);

    const postReleaseBoot = await apiJson(baseUrl, '/api/workspace', { token: stuSession.token });
    const stuAutoPost = postReleaseBoot.data.submissions.find(
      (s: any) => s.assignmentId === 'ia-asg-auto'
    );
    assert.equal(stuAutoPost.score, 100);
    assert.equal(stuAutoPost.released, true);
    const asgPost = postReleaseBoot.data.assignments.find((a: any) => a.id === 'ia-asg-auto');
    assert.equal(asgPost.elements.find((e: any) => e.id === 'el-mcq').correctOptionIndex, 1);
    assert.deepEqual(asgPost.elements.find((e: any) => e.id === 'el-gap').gapAnswers, [
      'komme',
      'lerne',
    ]);

    // 7. Mixed interactive assignment: MCQ scored, short_answer & writing remain ungraded, status stays 'submitted'
    const mixedAnswers = {
      'mx-mcq': 0,
      'mx-short': '16:15',
      'mx-writing': 'Ich stehe jeden Tag um 7 Uhr auf und trinke Kaffee.',
    };
    const mixedScoreCheck = scoreInteractiveAssignment(mixedElements, mixedAnswers, 100);
    assert.equal(mixedScoreCheck.isPurelyAutoGradable, false);
    assert.equal(mixedScoreCheck.autoScore, 20);
    assert.equal(mixedScoreCheck.autoMaxPoints, 20);
    assert.equal(mixedScoreCheck.openEndedMaxPoints, 80);
    assert.equal(mixedScoreCheck.perElement['mx-mcq'].earned, 20);
    assert.equal(mixedScoreCheck.perElement['mx-short'].earned, null);
    assert.equal(mixedScoreCheck.perElement['mx-short'].needsLecturerGrading, true);
    assert.equal(mixedScoreCheck.perElement['mx-writing'].earned, null);
    assert.equal(mixedScoreCheck.perElement['mx-writing'].needsLecturerGrading, true);

    const mixedSubRes = await apiJson(baseUrl, '/api/assignments/ia-asg-mixed/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', elementAnswers: mixedAnswers },
    });
    assert.equal(mixedSubRes.status, 200);
    assert.equal(mixedSubRes.data.submission.status, 'submitted');
    assert.equal(mixedSubRes.data.submission.score, undefined);
    assert.deepEqual(mixedSubRes.data.submission.elementAnswers, mixedAnswers);

    const lecBootMixed = await apiJson(baseUrl, '/api/workspace', { token: lecSession.token });
    const lecMixedSub = lecBootMixed.data.submissions.find(
      (s: any) => s.assignmentId === 'ia-asg-mixed' && s.studentId === 'ia-stu-1'
    );
    assert.equal(lecMixedSub.status, 'submitted');
    assert.equal(lecMixedSub.score, 20);

    // 8. Plain assignment (no elements): rejects elementAnswers, submits plain text normally
    const plainWithAnswers = await apiJson(baseUrl, '/api/assignments/ia-asg-plain/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', textResponse: 'Essay', elementAnswers: { x: 1 } },
    });
    assert.equal(plainWithAnswers.status, 400);

    const plainSubRes = await apiJson(baseUrl, '/api/assignments/ia-asg-plain/submit', {
      method: 'POST',
      token: stuSession.token,
      body: { mode: 'typed', textResponse: 'Mein Aufsatz ueber Berlin.' },
    });
    assert.equal(plainSubRes.status, 200);
    assert.equal(plainSubRes.data.submission.textResponse, 'Mein Aufsatz ueber Berlin.');
    assert.equal(plainSubRes.data.submission.status, 'submitted');
    assert.equal(plainSubRes.data.submission.revisions.length, 1);
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await closeDatabase();
  }
});
