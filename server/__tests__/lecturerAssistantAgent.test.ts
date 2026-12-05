import assert from 'node:assert/strict';
import test from 'node:test';

test('POST /api/ai/lecturer-assistant/execute-action enforces ownership and executes all 5 lecturer actions', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    { createSession },
    assignmentsRepo,
    coursesRepo,
    enrollmentsRepo,
    liveSessionsRepo,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../repositories/assignmentsRepo.ts'),
    import('../repositories/coursesRepo.ts'),
    import('../repositories/enrollmentsRepo.ts'),
    import('../repositories/liveSessionsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();

  await db.insert(schema.users).values([
    { id: 'ai-lec-a', role: 'dosen', name: 'Dr. Larasati', email: 'ai-lec-a@example.test', initials: 'DL' },
    { id: 'ai-lec-b', role: 'dosen', name: 'Other Lecturer', email: 'ai-lec-b@example.test', initials: 'OL' },
  ]);

  const courseId = 'ai-course-a';
  await db.insert(schema.courses).values({
    id: courseId,
    lecturerId: 'ai-lec-a',
    code: 'JR242',
    title: 'Schreiben A1',
    instructor: 'Dr. Larasati',
    semester: 'Ganjil 2026/2027',
    coverImage: '',
    scheduleLabel: 'Mon · 09:00',
    nextClassLabel: 'Hall 101',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true },
  });

  const sessionA = await createSession('ai-lec-a');
  const sessionB = await createSession('ai-lec-b');
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const execAction = (token: string, body: unknown) =>
    fetch(`${base}/api/ai/lecturer-assistant/execute-action`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  try {
    // Ownership check: lecturer B cannot execute actions on lecturer A's course
    const denied = await execAction(sessionB.token, {
      courseId,
      actionType: 'create_announcement',
      payload: { title: 'Unauthorized', body: 'Should fail' },
    });
    assert.equal(denied.status, 403);

    // 1. Draft assignment (published must be false)
    const asgResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'create_assignment',
      payload: {
        title: 'Textproduktion 7: Urlaub',
        category: 'Essays',
        dueDate: '2026-12-15',
        dueTime: '23:59',
        points: 100,
        brief: 'Schreiben Sie 100 Wörter über Ihren letzten Urlaub.',
        instructions: ['Gunakan Perfekt.', 'Sertakan minimal 5 kosakata baru.'],
        criteria: [
          { title: 'Grammatik', maxPoints: 50 },
          { title: 'Inhalt', maxPoints: 50 },
        ],
      },
    });
    assert.equal(asgResp.status, 201);
    const asgRes = (await asgResp.json()) as { ok: boolean; createdId: string; entityKind: string; draft: boolean };
    assert.equal(asgRes.ok, true);
    assert.equal(asgRes.entityKind, 'assignment');
    assert.equal(asgRes.draft, true);
    const createdAsg = await assignmentsRepo.findAssignmentById(asgRes.createdId);
    assert.ok(createdAsg);
    assert.equal(createdAsg.published, false);
    assert.equal(createdAsg.rubric.length, 2);
    assert.ok((createdAsg.elements?.length ?? 0) >= 2);

    // 2. Draft live session with starter elements
    const liveResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'create_live_session',
      payload: {
        title: 'Wiederholung Perfekt',
        scheduledDate: '2026-12-10',
        startTime: '09:00',
        durationMinutes: 60,
        rpsWeek: 10,
        starterElements: [
          {
            type: 'mcq',
            title: 'Warm-up Perfekt',
            instruction: 'Wählen Sie das richtige Hilfsverb.',
            options: ['Ich habe gegangen.', 'Ich bin gegangen.'],
            correctIndex: 1,
            points: 10,
          },
          {
            type: 'short_answer',
            title: 'Kurze Frage',
            instruction: 'Was haben Sie am Wochenende gemacht?',
            points: 20,
          },
        ],
      },
    });
    assert.equal(liveResp.status, 201);
    const liveRes = (await liveResp.json()) as { ok: boolean; createdId: string; entityKind: string; draft: boolean };
    assert.equal(liveRes.entityKind, 'live_session');
    assert.equal(liveRes.draft, true);
    const createdLive = await liveSessionsRepo.getLiveSessionByIdFormatted(liveRes.createdId);
    assert.ok(createdLive);
    assert.equal(createdLive.status, 'draft');
    assert.equal(createdLive.elements.length, 2);

    // 3. Announcement
    const annResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'create_announcement',
      payload: {
        title: 'Pengingat Pengumpulan',
        body: 'Mohon kumpulkan tugas sebelum hari Jumat pukul 23:59.',
      },
    });
    assert.equal(annResp.status, 201);

    // 4. Exam
    const examResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'create_exam',
      payload: {
        title: 'UAS Schreiben A1',
        date: '2026-12-20',
        time: '09:00 - 10:30',
        room: 'Ruang 204',
      },
    });
    assert.equal(examResp.status, 201);
    const examRes = (await examResp.json()) as { createdId: string };
    const createdExam = await coursesRepo.findExamById(examRes.createdId);
    assert.ok(createdExam);
    assert.equal(createdExam.room, 'Ruang 204');

    // 5. Attendance session
    const attResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'create_attendance_session',
      payload: {
        title: 'Pertemuan 11',
        date: '2026-12-11',
        prefill: 'present',
      },
    });
    assert.equal(attResp.status, 201);
    const attRes = (await attResp.json()) as { createdId: string };
    const attSessions = await enrollmentsRepo.listAttendanceForCourses([courseId]);
    assert.ok(attSessions.some((s) => s.id === attRes.createdId));

    // 6. Bulk attendance update (enroll a student first)
    await db.insert(schema.users).values({
      id: 'ai-stu-1',
      role: 'mahasiswa',
      name: 'Budi Santoso',
      email: 'ai-stu-1@example.test',
      nim: '2401001',
      initials: 'BS',
    });
    await db.insert(schema.enrollments).values({
      id: 'enr-ai-1',
      courseId,
      studentId: 'ai-stu-1',
      status: 'active',
    });
    const attUpdateResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'update_attendance_cells',
      payload: {
        sessionId: attRes.createdId,
        sessionTitle: 'Pertemuan 11',
        sessionDate: '2026-12-11',
        changes: [
          { studentId: 'ai-stu-1', studentName: 'Budi Santoso', status: 'excused', note: 'Sakit' },
        ],
      },
    });
    assert.equal(attUpdateResp.status, 201);
    const attAfterUpdate = await enrollmentsRepo.listAttendanceForCourses([courseId]);
    const updatedSess = attAfterUpdate.find((s) => s.id === attRes.createdId);
    assert.equal(updatedSess?.records['ai-stu-1'], 'excused');

    // 7. RPS week update
    const rpsResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'update_rps_week',
      payload: {
        week: 5,
        title: 'Perfekt & Alltag',
        topic: 'Berichten über die Vergangenheit',
        learningActivity: 'Partnerinterview & Schreibübung',
        assessmentNote: 'Textproduktion 5',
        cpmkCodes: ['CPMK-2'],
      },
    });
    assert.equal(rpsResp.status, 201);
    const courseAfterRps = await coursesRepo.findCourseRowById(courseId);
    const rpsSections = (courseAfterRps?.sections as Array<{ week: number; title: string }>) ?? [];
    assert.ok(rpsSections.some((s) => s.week === 5 && s.title === 'Perfekt & Alltag'));

    // Verify legacy correctIndex was normalized to canonical correctOptionIndex on live session
    assert.equal(createdLive.elements[0]?.correctOptionIndex, 1);

    // 8. Interactive Visual Builder Lesson draft
    const lessonResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'create_lesson',
      payload: {
        title: 'Perfekt mit haben und sein',
        description: 'Interaktive Einführung in das Perfekt.',
        weekNumber: 5,
        duration: '20 min',
        elements: [
          {
            type: 'text',
            title: 'Lernziel',
            bodyText: 'Nach dieser Lektion können Sie Perfekt-Sätze bilden.',
          },
          {
            type: 'flashcards',
            title: 'Partizip II Karten',
            flashcards: [
              { front: 'gehen', back: 'ist gegangen' },
              { front: 'machen', back: 'hat gemacht' },
            ],
          },
          {
            type: 'multi_select',
            title: 'Welche Verben nutzen sein?',
            instruction: 'Wählen Sie alle richtigen Antworten.',
            options: ['gehen', 'fahren', 'kaufen', 'fliegen'],
            correctOptionIndices: [0, 1, 3],
            points: 15,
            layoutWidth: 'half',
          },
          {
            type: 'categorize',
            title: 'haben oder sein?',
            categories: [
              { id: 'c_haben', label: 'haben' },
              { id: 'c_sein', label: 'sein' },
            ],
            categorizeItems: [
              { text: 'lernen', categoryId: 'c_haben' },
              { text: 'kommen', categoryId: 'c_sein' },
            ],
            points: 20,
            layoutWidth: 'half',
          },
        ],
      },
    });
    assert.equal(lessonResp.status, 201);
    const lessonRes = (await lessonResp.json()) as {
      ok: boolean;
      createdId: string;
      entityKind: string;
      draft: boolean;
      elementCount?: number;
      builderTarget?: { targetType: string; targetId: string };
    };
    assert.equal(lessonRes.ok, true);
    assert.equal(lessonRes.entityKind, 'lesson');
    assert.equal(lessonRes.draft, true);
    assert.equal(lessonRes.elementCount, 4);
    assert.deepEqual(lessonRes.builderTarget, { targetType: 'lesson', targetId: lessonRes.createdId });

    // 9. Append visual blocks to existing lesson + verify version checkpoint
    const appendResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'update_visual_blocks',
      payload: {
        targetType: 'lesson',
        targetId: lessonRes.createdId,
        targetTitle: 'Perfekt mit haben und sein',
        mode: 'append',
        elements: [
          {
            type: 'likert_poll',
            title: 'Confidence Check',
            pollMode: 'likert',
            likertScale: 5,
            likertLowLabel: 'Unsicher',
            likertHighLabel: 'Sicher',
          },
        ],
      },
    });
    assert.equal(appendResp.status, 201);
    const appendRes = (await appendResp.json()) as { ok: boolean; elementCount?: number };
    assert.equal(appendRes.ok, true);
    assert.equal(appendRes.elementCount, 5);
    const updatedLesson = await coursesRepo.findLessonById(lessonRes.createdId);
    assert.ok(updatedLesson);
    const lessonElements = (updatedLesson.elements as Array<{ type: string }>) ?? [];
    const lessonVersions = (updatedLesson.versions as Array<{ label: string }>) ?? [];
    assert.equal(lessonElements.length, 5);
    assert.equal(lessonElements[4]?.type, 'likert_poll');
    assert.ok(lessonVersions.some((v) => v.label === 'Before AI Studio update'));

    // 10. Replace visual blocks on existing assignment + verify version checkpoint
    const replaceAsgResp = await execAction(sessionA.token, {
      courseId,
      actionType: 'update_visual_blocks',
      payload: {
        targetType: 'assignment',
        targetId: asgRes.createdId,
        targetTitle: 'Textproduktion 7: Urlaub',
        mode: 'replace',
        elements: [
          {
            type: 'text',
            title: 'Teil 1: Vorbereitung',
            bodyText: 'Lesen Sie die Hinweise sorgfältig.',
          },
          {
            type: 'writing',
            title: 'Urlaubsbericht',
            instruction: 'Schreiben Sie 100 Wörter im Perfekt.',
            points: 80,
          },
        ],
      },
    });
    assert.equal(replaceAsgResp.status, 201);
    const updatedAsg = await assignmentsRepo.findAssignmentById(asgRes.createdId);
    assert.ok(updatedAsg);
    assert.equal(updatedAsg.elements?.length, 2);
    assert.equal(updatedAsg.elements?.[1]?.type, 'writing');
    assert.ok((updatedAsg.versions ?? []).some((v) => v.label === 'Before AI Studio update'));

    // Verify executed AI actions are logged in agent_tasks for the Agents tab
    const tasks = await coursesRepo.listAgentTasksForCourses([courseId]);
    assert.ok(tasks.length >= 10);
    assert.ok(tasks.every((task) => task.status === 'approved'));
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
