import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Live Class end-to-end features: auto-refresh payload, manual/bulk/auto attendance, cancel class, explicit release gating, and open-ended grading', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }] =
    await Promise.all([
      import('../../server.ts'),
      import('../db/client.ts'),
      import('../db/schema.ts'),
      import('../security.ts'),
    ]);

  await runMigrations();
  const db = getDb();
  const password = 'ValidPass123!';
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' });
  await db.insert(schema.users).values([
    {
      id: 'lc-lec-1',
      role: 'dosen',
      name: 'Lecturer One',
      email: 'lc-lec-1@example.test',
      initials: 'L1',
      passwordHash: hashPassword(password),
    },
    {
      id: 'lc-lec-2',
      role: 'dosen',
      name: 'Lecturer Two',
      email: 'lc-lec-2@example.test',
      initials: 'L2',
      passwordHash: hashPassword(password),
    },
    {
      id: 'lc-stu-1',
      role: 'mahasiswa',
      name: 'Student One',
      email: 'lc-stu-1@example.test',
      nim: 'LC001',
      initials: 'S1',
      passwordHash: hashPassword(password),
    },
    {
      id: 'lc-stu-2',
      role: 'mahasiswa',
      name: 'Student Two',
      email: 'lc-stu-2@example.test',
      nim: 'LC002',
      initials: 'S2',
      passwordHash: hashPassword(password),
    },
    {
      id: 'lc-stu-outsider',
      role: 'mahasiswa',
      name: 'Outsider Student',
      email: 'lc-stu-out@example.test',
      nim: 'LC999',
      initials: 'SO',
      passwordHash: hashPassword(password),
    },
  ]);

  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;

    const headers = (token?: string) => ({
      'X-Requested-With': 'LarasApp',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    });

    const login = async (identifier: string) => {
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ identifier, password }),
      });
      assert.equal(res.status, 200);
      return ((await res.json()) as { token: string }).token;
    };

    const call = (token: string, route: string, method = 'GET', body?: unknown) =>
      fetch(`${base}${route}`, {
        method,
        headers: headers(token),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    const lec1 = await login('lc-lec-1@example.test');
    const lec2 = await login('lc-lec-2@example.test');
    const stu1 = await login('lc-stu-1@example.test');
    const stu2 = await login('lc-stu-2@example.test');

    // Create course owned by lc-lec-1
    const courseRes = await call(lec1, '/api/courses', 'POST', {
      code: 'DEU-LIVE',
      title: 'Live Class Features Course',
      semester: 'Test 2026',
    });
    assert.equal(courseRes.status, 201);
    const courseId = ((await courseRes.json()) as { course: { id: string } }).course.id;

    // Enroll ONLY lc-stu-1 and lc-stu-2 (NOT lc-stu-outsider)
    const { eq, and } = await import('drizzle-orm');
    await db
      .delete(schema.enrollments)
      .where(
        and(
          eq(schema.enrollments.courseId, courseId),
          eq(schema.enrollments.studentId, 'lc-stu-outsider')
        )
      );
    for (const studentId of ['lc-stu-1', 'lc-stu-2']) {
      await db
        .insert(schema.enrollments)
        .values({ id: `enr-${studentId}`, courseId, studentId, status: 'active' })
        .onConflictDoNothing();
    }

    // Create a live session whose start time is 5 minutes in the PAST -> check-in is open AND late
    const now = new Date();
    const pastStart = new Date(now.getTime() - 5 * 60_000);
    const pastTime = pastStart.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Jakarta',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    const todayDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);

    const createRes = await call(lec1, `/api/courses/${courseId}/live-sessions`, 'POST', {
      title: 'Woche 5 · Bahnhof & Dialog',
      scheduledDate: todayDate,
      startTime: pastTime,
    });
    assert.equal(createRes.status, 201);
    const sessionId = ((await createRes.json()) as { session: { id: string } }).session.id;

    // Populate rich elements with MCQ, gap_fill, pair_match, and open-ended writing
    const elements = [
      {
        id: 'el-mcq',
        type: 'mcq',
        title: 'Frage 1',
        instruction: 'Pilih jawaban',
        instructionDe: 'Wählen Sie die richtige Antwort.',
        instructionId: 'Pilih jawaban yang benar.',
        points: 10,
        options: ['der Zug', 'das Buch'],
        correctOptionIndex: 0,
        explanation: 'Zug means train.',
      },
      {
        id: 'el-gap',
        type: 'gap_fill',
        title: 'Lückentext',
        instruction: 'Isi bagian kosong',
        instructionDe: 'Ergänzen Sie die Lücken.',
        instructionId: 'Isi bagian kosong.',
        points: 10,
        gapTemplate: 'Ich ___ nach ___ gefahren.',
        gapAnswers: ['bin', 'Berlin'],
      },
      {
        id: 'el-pair',
        type: 'pair_match',
        title: 'Zuordnen',
        instruction: 'Pasangkan',
        instructionDe: 'Ordnen Sie zu.',
        instructionId: 'Pasangkan.',
        points: 10,
        pairs: [
          { left: 'der Bahnhof', right: 'stasiun' },
          { left: 'die Fahrkarte', right: 'tiket' },
          { left: 'das Gleis', right: 'peron' },
        ],
      },
      {
        id: 'el-write',
        type: 'writing',
        title: 'Kurzer Text',
        instruction: 'Tulis paragraf',
        instructionDe: 'Schreiben Sie zwei Sätze.',
        instructionId: 'Tulis dua kalimat.',
        points: 10,
        answerKeyText: 'Musterlösung: Ich fahre mit dem Zug.',
      },
    ];
    const patchRes = await call(lec1, `/api/live-sessions/${sessionId}/elements`, 'PATCH', {
      elements,
    });
    assert.equal(patchRes.status, 200);

    // Publish live
    assert.equal(
      (await call(lec1, `/api/live-sessions/${sessionId}/publish`, 'POST', { status: 'live' })).status,
      200
    );

    // Feature 2 (auto-attendance on check-in): lc-stu-1 checks in AFTER startTime -> recorded as 'late'
    const checkInRes = await call(stu1, `/api/live-sessions/${sessionId}/check-in`, 'POST', {});
    assert.equal(checkInRes.status, 200);
    const checkInJson = (await checkInRes.json()) as {
      attempt: Record<string, unknown>;
      attendanceStatus?: string;
    };
    assert.equal(checkInJson.attendanceStatus, 'late');
    assert.equal('score' in checkInJson.attempt, false);

    // Verify attendance_sessions row was auto-created and lc-stu-1 is marked 'late'
    const attSessions = await db
      .select()
      .from(schema.attendanceSessions)
      .where(
        and(
          eq(schema.attendanceSessions.courseId, courseId),
          eq(schema.attendanceSessions.date, todayDate)
        )
      );
    assert.equal(attSessions.length, 1);
    const attRecs1 = await db
      .select()
      .from(schema.attendanceRecords)
      .where(eq(schema.attendanceRecords.sessionId, attSessions[0].id));
    assert.equal(attRecs1.find((r) => r.studentId === 'lc-stu-1')?.status, 'late');

    // Feature 2 (manual single & bulk attendance + auth + enrollment checks):
    // Non-owner lecturer rejected with 403
    assert.equal(
      (
        await call(lec2, `/api/live-sessions/${sessionId}/attendance`, 'POST', {
          studentId: 'lc-stu-2',
          status: 'excused',
        })
      ).status,
      403
    );
    // Non-enrolled student rejected with 400
    const nonEnrolledRes = await call(lec1, `/api/live-sessions/${sessionId}/attendance`, 'POST', {
      studentId: 'lc-stu-outsider',
      status: 'present',
    });
    assert.equal(nonEnrolledRes.status, 400);

    // Owning lecturer sets single student excused
    const singleAttRes = await call(lec1, `/api/live-sessions/${sessionId}/attendance`, 'POST', {
      studentId: 'lc-stu-2',
      status: 'excused',
    });
    assert.equal(singleAttRes.status, 200);

    // Owning lecturer bulk "Mark all present"
    const bulkAttRes = await call(lec1, `/api/live-sessions/${sessionId}/attendance`, 'POST', {
      studentIds: ['lc-stu-1', 'lc-stu-2'],
      status: 'present',
    });
    assert.equal(bulkAttRes.status, 200);
    const bulkAttJson = (await bulkAttRes.json()) as {
      attendance: { records: Record<string, string> };
    };
    assert.equal(bulkAttJson.attendance.records['lc-stu-1'], 'present');
    assert.equal(bulkAttJson.attendance.records['lc-stu-2'], 'present');

    // Feature 1 & 4: Student answers and submits, then inspect payloads BEFORE release
    const ansRes = await call(stu1, `/api/live-sessions/${sessionId}/answer`, 'POST', {
      baseRevision: 0,
      answers: {
        'el-mcq': 0,
        'el-gap': ['bin', 'Berlin'],
        'el-pair': { 'der Bahnhof': 'stasiun', 'die Fahrkarte': 'tiket', 'das Gleis': 'peron' },
        'el-write': 'Ich fahre morgen mit dem Zug nach Berlin.',
      },
    });
    assert.equal(ansRes.status, 200);

    const submitRes = await call(stu1, `/api/live-sessions/${sessionId}/submit`, 'POST', {});
    assert.equal(submitRes.status, 200);
    const submitJson = (await submitRes.json()) as { attempt: Record<string, unknown> };
    // Score MUST NOT leak on submit before release!
    assert.equal('score' in submitJson.attempt, false);
    assert.equal('feedback' in submitJson.attempt, false);

    // Releasing results while still 'live' is rejected with 409
    assert.equal(
      (await call(lec1, `/api/live-sessions/${sessionId}/release-results`, 'POST', {})).status,
      409
    );

    // Lecturer ends the class -> status 'completed', resultsReleasedAt still null
    assert.equal(
      (await call(lec1, `/api/live-sessions/${sessionId}/publish`, 'POST', { status: 'completed' }))
        .status,
      200
    );

    // Feature 3: Cannot cancel an already completed class -> 409
    assert.equal(
      (await call(lec1, `/api/live-sessions/${sessionId}/publish`, 'POST', { status: 'cancelled' }))
        .status,
      409
    );

    // Feature 4: Student GET /api/live-sessions/:sessionId AFTER class ended but BEFORE release
    // MUST still strip score, feedback, gradedAt, answer keys, and true pair order
    const preReleaseStuRes = await call(stu1, `/api/live-sessions/${sessionId}`);
    assert.equal(preReleaseStuRes.status, 200);
    const preReleaseStu = (await preReleaseStuRes.json()) as {
      session: {
        status: string;
        resultsReleasedAt?: string | null;
        elements: Array<Record<string, unknown>>;
        attempts: Record<string, Record<string, unknown>>;
        versions?: unknown;
      };
    };
    assert.equal(preReleaseStu.session.status, 'completed');
    assert.equal(preReleaseStu.session.resultsReleasedAt ?? null, null);
    assert.equal('score' in preReleaseStu.session.attempts['lc-stu-1'], false);
    assert.equal('feedback' in preReleaseStu.session.attempts['lc-stu-1'], false);
    assert.equal('gradedAt' in preReleaseStu.session.attempts['lc-stu-1'], false);
    assert.deepEqual(preReleaseStu.session.versions, []);

    const preMcq = preReleaseStu.session.elements.find((e) => e.id === 'el-mcq')!;
    const preGap = preReleaseStu.session.elements.find((e) => e.id === 'el-gap')!;
    const preWrite = preReleaseStu.session.elements.find((e) => e.id === 'el-write')!;
    const prePair = preReleaseStu.session.elements.find((e) => e.id === 'el-pair') as {
      pairs: Array<{ left: string; right: string }>;
    };
    assert.equal('correctOptionIndex' in preMcq, false);
    assert.equal('explanation' in preMcq, false);
    assert.equal('gapAnswers' in preGap, false);
    assert.equal('answerKeyText' in preWrite, false);
    // Pairs must not match the true answer mapping index-for-index
    assert.equal(
      prePair.pairs.every((p, idx) => p.right === elements[2].pairs![idx].right),
      false
    );

    // Feature 1: Owning lecturer GET /api/live-sessions/:sessionId sees full keys & attempts; other lecturer gets 403
    assert.equal((await call(lec2, `/api/live-sessions/${sessionId}`)).status, 403);
    const lecGetRes = await call(lec1, `/api/live-sessions/${sessionId}`);
    assert.equal(lecGetRes.status, 200);
    const lecGet = (await lecGetRes.json()) as {
      session: {
        elements: Array<Record<string, unknown>>;
        attempts: Record<string, { score?: number; gradedAt?: string }>;
      };
    };
    assert.equal(lecGet.session.elements.find((e) => e.id === 'el-mcq')?.correctOptionIndex, 0);
    assert.equal(lecGet.session.attempts['lc-stu-1']?.score, 39);
    assert.equal(lecGet.session.attempts['lc-stu-1']?.gradedAt, undefined);

    // Feature 6: Lecturer grades student's open-ended response -> sets gradedAt and updates score
    const gradeRes = await call(lec1, `/api/live-sessions/${sessionId}/grade`, 'POST', {
      studentId: 'lc-stu-1',
      score: 38,
      feedback: 'Sehr gute Sätze!',
    });
    assert.equal(gradeRes.status, 200);

    // Feature 4: Lecturer releases results (first call -> alreadyReleased: false; second call -> idempotent)
    const releaseRes1 = await call(lec1, `/api/live-sessions/${sessionId}/release-results`, 'POST', {});
    assert.equal(releaseRes1.status, 200);
    const releaseJson1 = (await releaseRes1.json()) as {
      resultsReleasedAt: string;
      alreadyReleased: boolean;
    };
    assert.ok(releaseJson1.resultsReleasedAt);
    assert.equal(releaseJson1.alreadyReleased, false);

    const releaseRes2 = await call(lec1, `/api/live-sessions/${sessionId}/release-results`, 'POST', {});
    assert.equal(releaseRes2.status, 200);
    const releaseJson2 = (await releaseRes2.json()) as {
      resultsReleasedAt: string;
      alreadyReleased: boolean;
    };
    assert.equal(releaseJson2.alreadyReleased, true);
    assert.equal(releaseJson2.resultsReleasedAt, releaseJson1.resultsReleasedAt);

    // Student now receives full score, feedback, gradedAt, and true answer keys
    const postReleaseStuRes = await call(stu1, `/api/live-sessions/${sessionId}`);
    assert.equal(postReleaseStuRes.status, 200);
    const postReleaseStu = (await postReleaseStuRes.json()) as {
      session: {
        resultsReleasedAt?: string | null;
        elements: Array<Record<string, unknown>>;
        attempts: Record<string, { score?: number; feedback?: string; gradedAt?: string }>;
      };
    };
    assert.equal(postReleaseStu.session.resultsReleasedAt, releaseJson1.resultsReleasedAt);
    assert.equal(postReleaseStu.session.attempts['lc-stu-1']?.score, 38);
    assert.equal(postReleaseStu.session.attempts['lc-stu-1']?.feedback, 'Sehr gute Sätze!');
    assert.ok(postReleaseStu.session.attempts['lc-stu-1']?.gradedAt);
    assert.equal(postReleaseStu.session.elements.find((e) => e.id === 'el-mcq')?.correctOptionIndex, 0);
    assert.deepEqual(postReleaseStu.session.elements.find((e) => e.id === 'el-gap')?.gapAnswers, [
      'bin',
      'Berlin',
    ]);

    // Feature 3: Cancel class flow + 409 rejection on check-in / answer / submit
    // Create a second live session whose start time is 10 minutes in the FUTURE -> check-in is 'present'
    const futureStart = new Date(now.getTime() + 10 * 60_000);
    const futureTime = futureStart.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Jakarta',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    const futureDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(futureStart);
    const createRes2 = await call(lec1, `/api/courses/${courseId}/live-sessions`, 'POST', {
      title: 'Woche 6 · Cancellable Session',
      scheduledDate: futureDate,
      startTime: futureTime,
    });
    assert.equal(createRes2.status, 201);
    const cancelSessionId = ((await createRes2.json()) as { session: { id: string } }).session.id;

    assert.equal(
      (await call(lec1, `/api/live-sessions/${cancelSessionId}/publish`, 'POST', { status: 'live' }))
        .status,
      200
    );

    // Student 1 checks in BEFORE start time -> auto-recorded as 'present' (when different date, creates new attendance session)
    const onTimeCheckIn = await call(stu1, `/api/live-sessions/${cancelSessionId}/check-in`, 'POST', {});
    assert.equal(onTimeCheckIn.status, 200);
    const onTimeJson = (await onTimeCheckIn.json()) as { attendanceStatus?: string };
    assert.equal(onTimeJson.attendanceStatus, 'present');

    // Lecturer cancels the live session
    const cancelRes = await call(
      lec1,
      `/api/live-sessions/${cancelSessionId}/publish`,
      'POST',
      { status: 'cancelled' }
    );
    assert.equal(cancelRes.status, 200);

    // Student 2 check-in rejected with 409
    const cancelledCheckIn = await call(
      stu2,
      `/api/live-sessions/${cancelSessionId}/check-in`,
      'POST',
      {}
    );
    assert.equal(cancelledCheckIn.status, 409);

    // Student 1 answer & submit rejected with 409
    assert.equal(
      (
        await call(stu1, `/api/live-sessions/${cancelSessionId}/answer`, 'POST', {
          elementId: 'e1',
          value: 'hello',
          baseRevision: 0,
        })
      ).status,
      409
    );
    assert.equal(
      (await call(stu1, `/api/live-sessions/${cancelSessionId}/submit`, 'POST', {})).status,
      409
    );

    // Releasing results on a cancelled session is rejected with 409
    assert.equal(
      (await call(lec1, `/api/live-sessions/${cancelSessionId}/release-results`, 'POST', {}))
        .status,
      409
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
    await closeDatabase();
  }
});

test('UI implementation contracts for features 1, 2, 3, 4, 6, 7, 8, 9, and 10 are wired cleanly', () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const monitorSrc = read('src/components/live/LecturerLiveMonitor.tsx');
  // No leftover notAvailableReason placeholder stubs
  assert.equal(monitorSrc.includes('notAvailableReason'), false);
  // Feature 1: 15s polling + visibilitychange + focus + WIB refresh control
  assert.ok(monitorSrc.includes('15_000'));
  assert.ok(monitorSrc.includes('visibilitychange'));
  assert.ok(monitorSrc.includes('liveClass.lecturer.updatedAt'));
  // Feature 2, 3, 4: wired manual attendance, cancel class, release results
  assert.ok(monitorSrc.includes('onSetLiveAttendance'));
  assert.ok(monitorSrc.includes('onCancelClass'));
  assert.ok(monitorSrc.includes('onReleaseResults'));
  // Feature 9: responsive overflow container + sticky first column
  assert.ok(monitorSrc.includes('overflow-x-auto'));
  assert.ok(monitorSrc.includes('sticky left-0'));

  const liveViewSrc = read('src/components/LiveClassView.tsx');
  // Feature 1: student focus refresh
  assert.ok(liveViewSrc.includes('refreshLiveSession'));
  // Feature 7: offline disables Finish & passes isOffline to drawer
  assert.ok(liveViewSrc.includes('finishDisabled'));
  assert.ok(liveViewSrc.includes('isOffline={effectiveOffline}'));
  // Feature 8: draft dismiss handler & single-check ref
  assert.ok(liveViewSrc.includes('handleDismissDraft'));
  assert.ok(liveViewSrc.includes('draftCheckedKeyRef'));

  const drawerSrc = read('src/components/live/StudentKegiatanDrawer.tsx');
  // Feature 7: offline submit-all disabled with reason text
  assert.ok(drawerSrc.includes('isOffline'));
  assert.ok(drawerSrc.includes('liveClass.banner.offlineSubmitDisabled'));

  const resultsSrc = read('src/components/live/StudentResultsView.tsx');
  // Feature 6: awaiting grading chip instead of red 0/10
  assert.ok(resultsSrc.includes('awaitingGrading'));
  assert.ok(resultsSrc.includes('liveClass.results.awaitingGrading'));

  const rendererSrc = read('src/components/ActivityElementRenderer.tsx');
  // Feature 10: color-coded pair palette + bidirectional selection + valid sibling unpair button
  assert.ok(rendererSrc.includes('PAIR_PALETTE'));
  assert.ok(rendererSrc.includes('selectedRight'));
  assert.equal(rendererSrc.includes('role="button"'), false);
});
