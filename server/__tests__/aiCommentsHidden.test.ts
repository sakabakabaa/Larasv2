import test from 'node:test';
import assert from 'node:assert/strict';

test('AI comments never reach a student: accept, re-score, release, new round and live class', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  const [{ getDb, runMigrations }, schema, grades, subs, batch, live] = await Promise.all([
    import('../db/client.ts'), import('../db/schema.ts'), import('../repositories/gradesRepo.ts'),
    import('../repositories/submissionsRepo.ts'), import('../repositories/batchPreGradingRepo.ts'),
    import('../repositories/liveSessionsRepo.ts'),
  ]);
  await runMigrations();
  const db = getDb();
  const at = new Date('2026-12-01T00:00:00Z');
  const SECRET = 'Kalimatmu sudah runtut, namun akhiran artikelnya perlu diperbaiki.';
  await db.insert(schema.users).values([
    { id: 'ac-lec', role: 'dosen', name: 'Frau Lec', email: 'ac-lec@example.test', initials: 'FL' },
    { id: 'ac-stu', role: 'mahasiswa', name: 'Stu', email: 'ac-stu@example.test', nim: '55555551', initials: 'S' },
  ]);
  await db.insert(schema.courses).values({
    id: 'ac-c', lecturerId: 'ac-lec', code: 'AC-1', title: 'AC', instructor: 'Frau Lec', semester: 'T', coverImage: '',
    scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: [], cplOutcomes: [], cpmkOutcomes: [], sections: [],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
  });
  await db.insert(schema.assignments).values({
    id: 'ac-a', courseId: 'ac-c', title: 'Essay', category: 'Assignments', dueDate: '2027-12-01', dueTime: '23:59', points: 100,
    publicToken: 'ac-pub', published: true, brief: '', instructions: [], rubric: [], attachments: [], commonErrors: [],
    elements: [], versions: [], createdAt: at, updatedAt: at,
  });
  await db.insert(schema.submissions).values({
    id: 'ac-s', assignmentId: 'ac-a', courseId: 'ac-c', studentId: 'ac-stu', status: 'submitted', submittedAt: at.toISOString(),
    submissionMode: 'typed', textResponse: 'die Hund schläft', released: false, createdAt: at, updatedAt: at,
    revisions: [{ version: 1, submittedAt: at.toISOString(), mode: 'typed', textResponse: 'die Hund schläft' }],
    annotations: [{ id: 'n1', quote: 'die Hund', comment: SECRET, author: 'LARAS AI', createdAt: at.toISOString() }],
    aiDraft: { source: 'batch_ai', reviewStatus: 'pending', suggestedScore: 80, confidence: 0.9, summaryFeedback: SECRET, rubricScores: [], findings: [], generatedAt: at.toISOString() },
  });
  const student = async () => (await subs.listSubmissionsForCourses(['ac-c'], { studentId: 'ac-stu' }))[0];
  const save = (score: number, feedback: string) =>
    grades.gradeSubmissionRecord({ submissionId: 'ac-s', score, feedback, releaseNow: false, releasedById: 'ac-lec', releasedByName: 'Frau Lec' });

  await batch.acceptSubmissionAiSuggestion({ submissionId: 'ac-s', actor: { id: 'ac-lec', name: 'Frau Lec', role: 'dosen' } });
  // The lecturer takes over the score and signs the note, but leaves the AI words as they are.
  await save(85, SECRET);
  await subs.updateAnnotationOnSubmission('ac-s', 'n1', { severity: 'major', author: 'Frau Lec' });
  await save(85, `${SECRET}\n\nSchön, dass du dich verbessert hast!`);
  await db.update(schema.submissions).set({ released: true });

  const shared = await student();
  assert.deepEqual([shared.released, shared.score, shared.feedback, shared.annotations], [true, 85, 'Schön, dass du dich verbessert hast!', []]);
  assert.ok(!JSON.stringify(shared).includes('runtut'));
  const lecturer = (await subs.listSubmissionsForCourses(['ac-c']))[0];
  assert.ok(lecturer.feedback!.includes(SECRET) && lecturer.annotations[0].comment === SECRET, 'the lecturer keeps every comment');

  await subs.updateAnnotationOnSubmission('ac-s', 'n1', { comment: 'Hund ist maskulin, schau in dein Heft.', author: 'Frau Lec' });
  assert.deepEqual((await student()).annotations.map((n) => n.comment), ['Hund ist maskulin, schau in dein Heft.']);

  // The lecturer decides per note, AI suggestion and feedback what the student may read.
  const actor = { id: 'ac-lec', name: 'Frau Lec' };
  const draftNow = lecturer.aiDraft!;
  await db.update(schema.submissions).set({
    aiDraft: { ...draftNow, findings: [
      { id: 'f1', quote: 'Hund', comment: 'Genus prüfen', severity: 'major', status: 'pending' },
      { id: 'f2', quote: 'schläft', comment: 'GEHEIM', severity: 'minor', status: 'pending' },
    ] },
  });
  await subs.setAiCommentsShown({ submissionId: 'ac-s', show: true, findingIds: ['f1'], actor });
  await subs.setAiCommentsShown({ submissionId: 'ac-s', show: true, findingIds: ['f1'], actor });
  let seen = await student();
  assert.deepEqual(seen.annotations.map((n) => [n.id, n.comment]), [['n1', 'Hund ist maskulin, schau in dein Heft.'], ['ann-f1', 'Genus prüfen']]);
  assert.ok(!/GEHEIM|showToStudent|aiComment"|sourceFindingId/.test(JSON.stringify(seen)));
  assert.equal(seen.feedback, 'Schön, dass du dich verbessert hast!');
  await subs.setAiCommentsShown({ submissionId: 'ac-s', show: true, feedback: true, actor });
  assert.ok((await student()).feedback!.includes(SECRET));
  // Hiding takes notes back; a changed AI text needs a new decision.
  await subs.setAiCommentsShown({ submissionId: 'ac-s', show: false, actor });
  assert.deepEqual((await student()).annotations, []);
  await db.update(schema.submissions).set({ aiFeedback: SECRET.slice(0, 40) });
  await save(85, `${SECRET}\n\nSchön, dass du dich verbessert hast!`);
  seen = await student();
  assert.ok(!seen.feedback?.includes('runtut'));

  // An earlier round and its snapshot keep the rule.
  await db.update(schema.submissions).set({
    revisions: [
      { version: 1, submittedAt: at.toISOString(), mode: 'typed', grade: { score: 85, feedback: SECRET, aiFeedback: SECRET, annotations: [{ id: 'x', quote: 'q', comment: SECRET, author: 'LARAS AI', createdAt: '' }], released: true } },
      { version: 2, submittedAt: at.toISOString(), mode: 'typed' },
    ],
    previousGradeSnapshot: { score: 85, feedback: SECRET, aiFeedback: SECRET, clearedAt: at.toISOString(), wasReleased: true },
  });
  assert.ok(!JSON.stringify(await student()).includes('runtut'));

  const attempt = live.sanitizeLiveAttemptForStudent({
    studentId: 'ac-stu', checkedInAt: '', lastSavedAt: '', answers: {}, score: 90, feedback: `Super!\n${SECRET}`, aiFeedback: SECRET,
    annotations: { e1: [{ id: 'l1', quote: 'q', comment: SECRET, author: 'Frau Lec', sourceFindingId: 'f', createdAt: '' }] },
  }, true);
  assert.deepEqual([attempt.score, attempt.feedback, attempt.annotations, 'aiFeedback' in attempt], [90, 'Super!', undefined, false]);
});
