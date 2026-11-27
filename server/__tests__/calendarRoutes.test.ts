import test from 'node:test';
import assert from 'node:assert/strict';

test('calendar API persists personal events, exams, and live session reschedules with strict role & ownership checks', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, dbClient, schema, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  let server: ReturnType<typeof app.listen> | undefined;
  try {
    await dbClient.runMigrations();
    const db = dbClient.getDb();

    await db.insert(schema.users).values([
      {
        id: 'cal-lecturer',
        role: 'dosen',
        name: 'Dr. Jadwal',
        email: 'jadwal-dosen@example.test',
        initials: 'DJ',
      },
      {
        id: 'cal-other-lecturer',
        role: 'dosen',
        name: 'Dr. Other',
        email: 'jadwal-other@example.test',
        initials: 'DO',
      },
      {
        id: 'cal-student',
        role: 'mahasiswa',
        name: 'Sari Student',
        email: 'jadwal-student@example.test',
        initials: 'SS',
      },
      {
        id: 'cal-other-student',
        role: 'mahasiswa',
        name: 'Budi Student',
        email: 'jadwal-budi@example.test',
        initials: 'BS',
      },
    ]);

    await db.insert(schema.courses).values({
      id: 'cal-course-1',
      lecturerId: 'cal-lecturer',
      code: 'GER-101',
      title: 'Deutsch A1',
      instructor: 'Dr. Jadwal',
      semester: '2026/2027',
      coverImage: '',
      scheduleLabel: 'Mon, Wed 09:00',
      nextClassLabel: '',
      meeting: { daysOfWeek: [1, 3], startTime: '09:00', endTime: '10:30', room: 'R.201' },
      weights: {},
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: {},
    });

    await db.insert(schema.enrollments).values({
      id: 'enr-cal-1',
      courseId: 'cal-course-1',
      studentId: 'cal-student',
      status: 'active',
    });

    const lecturerSession = await createSession('cal-lecturer');
    const otherLecturerSession = await createSession('cal-other-lecturer');
    const studentSession = await createSession('cal-student');
    const otherStudentSession = await createSession('cal-other-student');

    server = app.listen(0);
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const base = `http://127.0.0.1:${addr.port}`;

    const mkHeaders = (token: string) => ({
      'X-Requested-With': 'LarasApp',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    });

    const lecturerHeaders = mkHeaders(lecturerSession.token);
    const otherLecturerHeaders = mkHeaders(otherLecturerSession.token);
    const studentHeaders = mkHeaders(studentSession.token);
    const otherStudentHeaders = mkHeaders(otherStudentSession.token);

    // 1. Personal event validation rejects end <= start
    const badTimeRes = await fetch(`${base}/api/calendar/events`, {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({
        title: 'Bad Time Block',
        category: 'study',
        eventDate: '2026-11-26',
        startTime: '15:00',
        endTime: '14:00',
        allDay: false,
      }),
    });
    assert.equal(badTimeRes.status, 400);

    // 2. Unenrolled student cannot attach personal event to another course
    const forbiddenCourseAttach = await fetch(`${base}/api/calendar/events`, {
      method: 'POST',
      headers: otherStudentHeaders,
      body: JSON.stringify({
        title: 'Sneaky link',
        category: 'study',
        eventDate: '2026-11-26',
        startTime: '14:00',
        endTime: '15:00',
        courseId: 'cal-course-1',
      }),
    });
    assert.equal(forbiddenCourseAttach.status, 403);

    // 3. Enrolled student creates a personal study block -> persisted & visible in workspace
    const createPersonalRes = await fetch(`${base}/api/calendar/events`, {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({
        title: 'Vocab review',
        category: 'study',
        eventDate: '2026-11-26',
        startTime: '14:00',
        endTime: '15:30',
        courseId: 'cal-course-1',
        location: 'Library',
        notes: 'Chapter 3',
      }),
    });
    assert.equal(createPersonalRes.status, 201);
    const createdPersonal = (await createPersonalRes.json()) as {
      event: { id: string; ownerUserId: string; title: string; completed: boolean };
    };
    assert.equal(createdPersonal.event.ownerUserId, 'cal-student');
    assert.equal(createdPersonal.event.completed, false);

    // Workspace returns personal event ONLY to owner, never to other student
    const studentWs = (await (await fetch(`${base}/api/workspace`, { headers: studentHeaders })).json()) as {
      personalEvents: Array<{ id: string }>;
    };
    assert.equal(studentWs.personalEvents.some((e) => e.id === createdPersonal.event.id), true);

    const otherStudentWs = (await (
      await fetch(`${base}/api/workspace`, { headers: otherStudentHeaders })
    ).json()) as { personalEvents: Array<{ id: string }> };
    assert.equal(otherStudentWs.personalEvents.some((e) => e.id === createdPersonal.event.id), false);

    // 4. Cross-user edit and delete return 403
    const crossPatch = await fetch(`${base}/api/calendar/events/${createdPersonal.event.id}`, {
      method: 'PATCH',
      headers: otherStudentHeaders,
      body: JSON.stringify({ title: 'Hijacked' }),
    });
    assert.equal(crossPatch.status, 403);

    const crossDelete = await fetch(`${base}/api/calendar/events/${createdPersonal.event.id}`, {
      method: 'DELETE',
      headers: otherStudentHeaders,
    });
    assert.equal(crossDelete.status, 403);

    // 5. Owner toggles completion and deletes personal event
    const toggleRes = await fetch(`${base}/api/calendar/events/${createdPersonal.event.id}`, {
      method: 'PATCH',
      headers: studentHeaders,
      body: JSON.stringify({ completed: true }),
    });
    assert.equal(toggleRes.status, 200);
    const toggled = (await toggleRes.json()) as { event: { completed: boolean } };
    assert.equal(toggled.event.completed, true);

    const delPersonalRes = await fetch(`${base}/api/calendar/events/${createdPersonal.event.id}`, {
      method: 'DELETE',
      headers: studentHeaders,
    });
    assert.equal(delPersonalRes.status, 200);

    // 6. Course Exam CRUD: student & non-owning lecturer blocked (403); owning lecturer succeeds
    const studentExamBlocked = await fetch(`${base}/api/courses/cal-course-1/exams`, {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({ title: 'Fake Exam', date: '2026-12-01', time: '09:00', room: 'R1' }),
    });
    assert.equal(studentExamBlocked.status, 403);

    const otherLecturerExamBlocked = await fetch(`${base}/api/courses/cal-course-1/exams`, {
      method: 'POST',
      headers: otherLecturerHeaders,
      body: JSON.stringify({ title: 'Other Exam', date: '2026-12-01', time: '09:00', room: 'R1' }),
    });
    assert.equal(otherLecturerExamBlocked.status, 403);

    const createExamRes = await fetch(`${base}/api/courses/cal-course-1/exams`, {
      method: 'POST',
      headers: lecturerHeaders,
      body: JSON.stringify({
        title: 'UTS Deutsch A1',
        date: '2026-12-02',
        time: '09:30',
        room: 'Hall B',
      }),
    });
    assert.equal(createExamRes.status, 201);
    const createdExam = (await createExamRes.json()) as {
      exam: { id: string; title: string; room: string; time: string };
    };
    assert.equal(createdExam.exam.room, 'Hall B');

    const updateExamRes = await fetch(`${base}/api/exams/${createdExam.exam.id}`, {
      method: 'PATCH',
      headers: lecturerHeaders,
      body: JSON.stringify({ room: 'Hall C', time: '10:15' }),
    });
    assert.equal(updateExamRes.status, 200);
    const updatedExam = (await updateExamRes.json()) as {
      exam: { room: string; time: string };
    };
    assert.equal(updatedExam.exam.room, 'Hall C');
    assert.equal(updatedExam.exam.time, '10:15');

    const deleteExamRes = await fetch(`${base}/api/exams/${createdExam.exam.id}`, {
      method: 'DELETE',
      headers: lecturerHeaders,
    });
    assert.equal(deleteExamRes.status, 200);

    // 7. Live session creation, rescheduling via PATCH /meta, and DELETE
    const createLiveRes = await fetch(`${base}/api/courses/cal-course-1/live-sessions`, {
      method: 'POST',
      headers: lecturerHeaders,
      body: JSON.stringify({
        title: 'Live Grammar Clinic',
        scheduledDate: '2026-11-27',
        startTime: '10:00',
      }),
    });
    assert.equal(createLiveRes.status, 201);
    const createdLive = (await createLiveRes.json()) as {
      session: { id: string; scheduledDate: string; startTime: string };
    };

    const rescheduleRes = await fetch(`${base}/api/live-sessions/${createdLive.session.id}/meta`, {
      method: 'PATCH',
      headers: lecturerHeaders,
      body: JSON.stringify({
        title: 'Live Grammar Clinic (Moved)',
        scheduledDate: '2026-11-28',
        startTime: '14:30',
      }),
    });
    assert.equal(rescheduleRes.status, 200);
    const rescheduled = (await rescheduleRes.json()) as {
      title: string;
      scheduledDate: string;
      startTime: string;
    };
    assert.equal(rescheduled.scheduledDate, '2026-11-28');
    assert.equal(rescheduled.startTime, '14:30');

    const studentDeleteLiveBlocked = await fetch(`${base}/api/live-sessions/${createdLive.session.id}`, {
      method: 'DELETE',
      headers: studentHeaders,
    });
    assert.equal(studentDeleteLiveBlocked.status, 403);

    const deleteLiveRes = await fetch(`${base}/api/live-sessions/${createdLive.session.id}`, {
      method: 'DELETE',
      headers: lecturerHeaders,
    });
    assert.equal(deleteLiveRes.status, 200);
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server!.close((err) => (err ? reject(err) : resolve()))
      );
    }
    await dbClient.closeDatabase();
  }
});
