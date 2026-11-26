import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('P2.2 acted_by_admin stamping across audit_logs, grade_releases, submissions, chat_messages, and scoping', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'p22-stamp-support-key';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p22-stamp-ai-key';
  delete process.env.IMPERSONATION_ENABLED;
  delete process.env.DATABASE_URL;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    impersonation,
    requestContext,
    guestSupportRepo,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../impersonation.ts'),
    import('../requestContext.ts'),
    import('../repositories/guestSupportRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  const admin = await createTestAdminSession('stmp-adm', 'stmp-adm@example.test', 'Stamp Admin');
  const lecA = await createTestUserWithSession({
    id: 'stmp-lec-a',
    role: 'dosen',
    name: 'Lecturer Alpha',
    email: 'stmp-leca@example.test',
  });
  const lecB = await createTestUserWithSession({
    id: 'stmp-lec-b',
    role: 'dosen',
    name: 'Lecturer Beta',
    email: 'stmp-lecb@example.test',
  });
  const stuA = await createTestUserWithSession({
    id: 'stmp-stu-a',
    role: 'mahasiswa',
    name: 'Student Alpha',
    email: 'stmp-stua@example.test',
    nim: '77110001',
    mustChangePassword: false,
  });

  const limits = { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] };
  await db.insert(schema.courses).values([
    {
      id: 'stmp-course-a',
      lecturerId: lecA.id,
      code: 'STMP-A',
      title: 'Stamp Course A',
      instructor: 'Lecturer Alpha',
      semester: 'Test',
      coverImage: '',
      scheduleLabel: '',
      nextClassLabel: '',
      meeting: {},
      weights: [],
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: limits,
    },
    {
      id: 'stmp-course-b',
      lecturerId: lecB.id,
      code: 'STMP-B',
      title: 'Stamp Course B',
      instructor: 'Lecturer Beta',
      semester: 'Test',
      coverImage: '',
      scheduleLabel: '',
      nextClassLabel: '',
      meeting: {},
      weights: [],
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: limits,
    },
  ]);

  await db.insert(schema.enrollments).values({
    id: 'stmp-enr-a',
    courseId: 'stmp-course-a',
    studentId: stuA.id,
    status: 'active',
  });

  await db.insert(schema.assignments).values({
    id: 'stmp-asg-a',
    courseId: 'stmp-course-a',
    title: 'Stamp Essay',
    category: 'Essays',
    dueDate: '2026-12-20',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 5,
    publicToken: 'stmp-pub-a',
    published: true,
    brief: '',
    instructions: [],
    rubric: [
      { id: 'c1', title: 'Clarity', maxPoints: 50, levels: [] },
      { id: 'c2', title: 'Depth', maxPoints: 50, levels: [] },
    ],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.courseFiles).values({
    id: 'stmp-trashed-file',
    courseId: 'stmp-course-a',
    name: 'old-notes.txt',
    kind: 'doc',
    size: '1 KB',
    sizeBytes: 100,
    mimeType: 'text/plain',
    uploadedAt: 'Today',
    extractedText: 'Old notes',
    attachedToAI: false,
    tags: [],
    trashed: true,
    deletedAt: now,
    versions: [],
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.chatThreads).values({
    id: 'stmp-dm-a',
    kind: 'dm',
    title: 'DM Alpha',
    subtitle: 'NIM 77110001',
    courseId: 'stmp-course-a',
    courseCode: 'STMP-A',
    studentId: stuA.id,
    studentNim: '77110001',
    participantIds: [lecA.id, stuA.id],
    updatedAtLabel: 'Today',
    updatedAtMs: Date.now(),
    unreadByGuest: 0,
  });

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (token: string, method: string, urlPath: string, body?: unknown) =>
    fetch(`${base}${urlPath}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // 1. Normal (non-impersonated) student submit -> NO acted_by_admin stamp
    const normalSubmitRes = await req(stuA.token, 'POST', '/api/assignments/stmp-asg-a/submit', {
      mode: 'typed',
      textResponse: 'First normal submission text with enough words for annotation.',
    });
    assert.equal(normalSubmitRes.status, 200);
    const normalSubBody = (await normalSubmitRes.json()) as { submission: { id: string } };
    const subId = normalSubBody.submission.id;

    const [subAfterNormal] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.id, subId));
    assert.equal(subAfterNormal?.lastActedByAdminId, null);
    assert.equal(subAfterNormal?.lastActedByAdminName, null);

    // Normal lecturer grade -> NO acted_by_admin stamp
    const normalGradeRes = await req(lecA.token, 'POST', `/api/submissions/${subId}/grade`, {
      score: 70,
      rubricScores: { c1: 35, c2: 35 },
      feedback: 'Normal lecturer draft grade',
      releaseNow: false,
    });
    assert.equal(normalGradeRes.status, 200);

    const normalAudits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.targetId, subId));
    assert.ok(normalAudits.length >= 1);
    for (const a of normalAudits) {
      assert.equal(a.actedByAdminId, null);
      assert.equal(a.actedByAdminName, null);
    }

    // 2. Impersonate Student A in 'full' mode -> submit & chat message stamped
    await impersonation.recordStepUp(admin.sessionId);
    await impersonation.startImpersonation({
      sessionId: admin.sessionId,
      adminId: admin.id,
      targetUserId: stuA.id,
      mode: 'full',
      reason: 'Helping student submit assignment',
    });

    const impSubmitRes = await req(admin.token, 'POST', '/api/assignments/stmp-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Impersonated student submission text with clear argument and structure.',
    });
    assert.equal(impSubmitRes.status, 200);

    const [subAfterImpSubmit] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.id, subId));
    assert.equal(subAfterImpSubmit?.lastActedByAdminId, admin.id);
    assert.equal(subAfterImpSubmit?.lastActedByAdminName, 'Stamp Admin');

    const stuChatRes = await req(admin.token, 'POST', '/api/chat/threads/stmp-dm-a/messages', {
      body: 'Message sent while impersonating student',
    });
    assert.equal(stuChatRes.status, 200);
    const stuChatBody = (await stuChatRes.json()) as { message: { id: string } };
    const [stuChatMsgRow] = await db
      .select()
      .from(schema.chatMessages)
      .where(eq(schema.chatMessages.id, stuChatBody.message.id));
    assert.equal(stuChatMsgRow?.actedByAdminId, admin.id);
    assert.equal(stuChatMsgRow?.actedByAdminName, 'Stamp Admin');

    await impersonation.stopImpersonation(admin.sessionId);

    // 3. Impersonate Lecturer A in 'full' mode -> grade save, release, annotation, file permanent delete (support audit), chat message
    await impersonation.recordStepUp(admin.sessionId);
    await impersonation.startImpersonation({
      sessionId: admin.sessionId,
      adminId: admin.id,
      targetUserId: lecA.id,
      mode: 'full',
      reason: 'Assisting lecturer with grade release',
    });

    const impGradeRes = await req(admin.token, 'POST', `/api/submissions/${subId}/grade`, {
      score: 90,
      rubricScores: { c1: 45, c2: 45 },
      feedback: 'Impersonated lecturer grade',
      releaseNow: false,
    });
    assert.equal(impGradeRes.status, 200);

    const impReleaseRes = await req(admin.token, 'POST', `/api/submissions/${subId}/release`, {});
    assert.equal(impReleaseRes.status, 200);

    const impAnnRes = await req(admin.token, 'POST', `/api/submissions/${subId}/annotations`, {
      quote: 'clear argument',
      comment: 'Strong thesis',
      severity: 'positive',
    });
    assert.equal(impAnnRes.status, 200);

    const impFileDelRes = await req(admin.token, 'DELETE', '/api/files/stmp-trashed-file/permanent');
    assert.equal(impFileDelRes.status, 200);

    const lecChatRes = await req(admin.token, 'POST', '/api/chat/threads/stmp-dm-a/messages', {
      body: 'Lecturer reply while impersonated',
    });
    assert.equal(lecChatRes.status, 200);

    // Verify grade_releases carries acted_by_admin
    const releaseRows = await db
      .select()
      .from(schema.gradeReleases)
      .where(eq(schema.gradeReleases.courseId, 'stmp-course-a'));
    const impReleaseRow = releaseRows.find((r) => r.actedByAdminId === admin.id);
    assert.ok(impReleaseRow, 'Expected grade_releases row stamped with actedByAdminId');
    assert.equal(impReleaseRow.actedByAdminName, 'Stamp Admin');
    assert.equal(impReleaseRow.releasedById, lecA.id);

    // Verify grade-history exposes actedByAdmin fields with actor = lecA
    const histRes = await req(lecA.token, 'GET', `/api/submissions/${subId}/grade-history`);
    assert.equal(histRes.status, 200);
    const histBody = (await histRes.json()) as {
      history: Array<{
        action: string;
        actorId: string | null;
        actorRole: string;
        actedByAdminId: string | null;
        actedByAdminName: string | null;
      }>;
    };
    const impSaveHist = histBody.history.find(
      (h) => h.actedByAdminId === admin.id && /Saved Draft Grade|Graded/i.test(h.action)
    );
    assert.ok(impSaveHist, 'grade-history must include stamped grade save');
    assert.equal(impSaveHist.actorId, lecA.id);
    assert.equal(impSaveHist.actorRole, 'dosen');
    assert.equal(impSaveHist.actedByAdminName, 'Stamp Admin');

    const impRelHist = histBody.history.find(
      (h) => h.actedByAdminId === admin.id && /Released/i.test(h.action)
    );
    assert.ok(impRelHist, 'grade-history must include stamped release');
    assert.equal(impRelHist.actorId, lecA.id);

    // Lecturer B cannot see course A's grade-history or course audit
    assert.equal((await req(lecB.token, 'GET', `/api/submissions/${subId}/grade-history`)).status, 403);
    assert.equal((await req(lecB.token, 'GET', '/api/courses/stmp-course-a/audit')).status, 403);

    // Stop impersonation -> admin global audit endpoint shows stamps, and new normal writes do NOT stamp
    await impersonation.stopImpersonation(admin.sessionId);

    const globalAuditRes = await req(admin.token, 'GET', '/api/audit');
    assert.equal(globalAuditRes.status, 200);
    const globalAuditBody = (await globalAuditRes.json()) as {
      logs: Array<{
        category: string;
        action: string;
        actorId: string | null;
        actedByAdminId: string | null;
        actedByAdminName: string | null;
      }>;
    };
    assert.ok(
      globalAuditBody.logs.some(
        (l) =>
          l.category === 'support' &&
          l.action === 'file_permanent_delete' &&
          l.actorId === lecA.id &&
          l.actedByAdminId === admin.id
      )
    );
    assert.ok(
      globalAuditBody.logs.some(
        (l) =>
          l.category === 'support' &&
          l.action === 'Sent Chat Message' &&
          l.actorId === stuA.id &&
          l.actedByAdminId === admin.id
      )
    );

    // Normal chat message after exit -> NOT stamped
    const normalChatRes = await req(lecA.token, 'POST', '/api/chat/threads/stmp-dm-a/messages', {
      body: 'Normal lecturer reply',
    });
    assert.equal(normalChatRes.status, 200);
    const normalChatBody = (await normalChatRes.json()) as { message: { id: string } };
    const [normalMsgRow] = await db
      .select()
      .from(schema.chatMessages)
      .where(eq(schema.chatMessages.id, normalChatBody.message.id));
    assert.equal(normalMsgRow?.actedByAdminId, null);
    assert.equal(normalMsgRow?.actedByAdminName, null);

    // Unit-check guestSupportRepo.appendMessage inside ALS context
    const gst = await guestSupportRepo.createThread({
      ref: 'gs-stmp-1',
      token: 'tok-stmp-1',
      nimHash: 'nimhash-1',
      ipHash: 'iphash-1',
      studentId: stuA.id,
      status: 'open',
    });
    const stampedGuestMsg = await requestContext.runWithRequestActorContext(
      {
        actorUser: {
          id: admin.id,
          role: 'admin',
          status: 'active',
          name: 'Stamp Admin',
          email: 'stmp-adm@example.test',
          initials: 'SA',
          language: 'id',
          passwordHash: null,
          passwordHashAlgo: 'scrypt',
          mustChangePassword: false,
          emailVerified: true,
          recoveryEmailVerified: false,
          recoveryPromptDismissed: true,
          welcomeTourSeen: true,
          practiceSessionsCount: 0,
          feedbackUptakeRate: 100,
        },
        effectiveUser: {
          id: lecA.id,
          role: 'dosen',
          status: 'active',
          name: 'Lecturer Alpha',
          email: 'stmp-leca@example.test',
          initials: 'LA',
          language: 'id',
          passwordHash: null,
          passwordHashAlgo: 'scrypt',
          mustChangePassword: false,
          emailVerified: true,
          recoveryEmailVerified: false,
          recoveryPromptDismissed: true,
          welcomeTourSeen: true,
          practiceSessionsCount: 0,
          feedbackUptakeRate: 100,
        },
        impersonationMode: 'full',
      },
      () =>
        guestSupportRepo.appendMessage(gst.id, {
          senderId: lecA.id,
          senderName: 'Lecturer Alpha',
          senderRole: 'lecturer',
          body: 'Support reply under ALS',
        })
    );
    assert.equal(stampedGuestMsg.actedByAdminId, admin.id);
    assert.equal(stampedGuestMsg.actedByAdminName, 'Stamp Admin');
  } finally {
    delete process.env.SUPPORT_HASH_KEY;
    delete process.env.AI_KEY_ENCRYPTION_SECRET;
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
