import test from 'node:test';
import assert from 'node:assert/strict';

test('assignment Draft -> Publish lifecycle, multi-part activities, student visibility guards, and DELETE', async () => {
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
        id: 'asg-builder-lecturer',
        role: 'dosen',
        name: 'Prof. Builder',
        email: 'asg-lecturer@example.test',
        initials: 'PB',
      },
      {
        id: 'asg-builder-other',
        role: 'dosen',
        name: 'Other Lecturer',
        email: 'asg-other@example.test',
        initials: 'OL',
      },
      {
        id: 'asg-builder-student',
        role: 'mahasiswa',
        name: 'Student One',
        email: 'asg-student@example.test',
        nim: '20269901',
        initials: 'SO',
      },
    ]);

    await db.insert(schema.courses).values({
      id: 'asg-course-1',
      lecturerId: 'asg-builder-lecturer',
      code: 'DE-201',
      title: 'Textproduktion',
      instructor: 'Prof. Builder',
      semester: 'Genap 2026',
      coverImage: '',
      scheduleLabel: '',
      nextClassLabel: '',
      meeting: {},
      weights: {},
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: {},
    });

    await db.insert(schema.enrollments).values({
      id: 'enr-asg-builder-1',
      courseId: 'asg-course-1',
      studentId: 'asg-builder-student',
    });

    const lecturerSession = await createSession('asg-builder-lecturer');
    const otherSession = await createSession('asg-builder-other');
    const studentSession = await createSession('asg-builder-student');

    server = app.listen(0);
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const lecturerHeaders = {
      'X-Requested-With': 'LarasApp',
      Authorization: `Bearer ${lecturerSession.token}`,
      'Content-Type': 'application/json',
    };
    const otherHeaders = {
      'X-Requested-With': 'LarasApp',
      Authorization: `Bearer ${otherSession.token}`,
      'Content-Type': 'application/json',
    };
    const studentHeaders = {
      'X-Requested-With': 'LarasApp',
      Authorization: `Bearer ${studentSession.token}`,
      'Content-Type': 'application/json',
    };

    // 1. Create an unpublished draft assignment
    const createRes = await fetch(`${baseUrl}/api/courses/asg-course-1/assignments`, {
      method: 'POST',
      headers: lecturerHeaders,
      body: JSON.stringify({
        title: 'Untitled Assignment 1',
        category: 'Assignments',
        dueDate: '2026-12-20',
        dueTime: '23:59',
        points: 100,
        allowedAttempts: 2,
        published: false,
        brief: '',
        instructions: [],
        criteria: [],
        elements: [],
      }),
    });
    assert.equal(createRes.status, 201);
    const { assignment: created } = (await createRes.json()) as {
      assignment: {
        id: string;
        published: boolean;
        publicToken: string;
        points: number;
        instructions: string[];
      };
    };
    assert.equal(created.published, false);
    assert.equal(created.points, 100);
    assert.deepEqual(created.instructions, []);

    // 2. Lecturer sees draft in /api/workspace; student does NOT
    const lecturerBoot = (await (
      await fetch(`${baseUrl}/api/workspace`, { headers: lecturerHeaders })
    ).json()) as { assignments: Array<{ id: string; published: boolean }> };
    assert.ok(lecturerBoot.assignments.some((a) => a.id === created.id && a.published === false));

    const studentBoot = (await (
      await fetch(`${baseUrl}/api/workspace`, { headers: studentHeaders })
    ).json()) as { assignments: Array<{ id: string }> };
    assert.equal(
      studentBoot.assignments.some((a) => a.id === created.id),
      false
    );

    // 3. Public token returns 404 while unpublished; student draft & submit return 403
    const publicDraftRes = await fetch(
      `${baseUrl}/api/public/assignments/${created.publicToken}`
    );
    assert.equal(publicDraftRes.status, 404);

    const studentDraftRes = await fetch(`${baseUrl}/api/assignments/${created.id}/draft`, {
      method: 'PUT',
      headers: studentHeaders,
      body: JSON.stringify({ elementAnswers: {} }),
    });
    assert.equal(studentDraftRes.status, 403);

    const studentSubmitDraftRes = await fetch(
      `${baseUrl}/api/assignments/${created.id}/submit`,
      {
        method: 'POST',
        headers: studentHeaders,
        body: JSON.stringify({ mode: 'typed', textResponse: 'Trying early' }),
      }
    );
    assert.equal(studentSubmitDraftRes.status, 403);

    // 4. Non-owner lecturer cannot patch or delete
    const otherPatch = await fetch(`${baseUrl}/api/assignments/${created.id}/elements`, {
      method: 'PATCH',
      headers: otherHeaders,
      body: JSON.stringify({ elements: [], meta: { title: 'Hijack' } }),
    });
    assert.equal(otherPatch.status, 403);

    const otherDelete = await fetch(`${baseUrl}/api/assignments/${created.id}`, {
      method: 'DELETE',
      headers: otherHeaders,
    });
    assert.equal(otherDelete.status, 403);

    // 5. Owning lecturer saves multi-part activities + full metadata + rubric while keeping manual points (100, not block sum 40)
    const activities = [
      { id: 'act-part-1', title: 'Part 1: Information Gathering' },
      { id: 'act-part-2', title: 'Part 2: Textproduktion' },
    ];
    const elements = [
      {
        id: 'el-q1',
        activityId: 'act-part-1',
        type: 'mcq',
        title: 'Key Fact',
        instruction: 'Pick the right fact.',
        instructionDe: '',
        showGerman: false,
        plannedMinutes: 2,
        points: 10,
        layoutWidth: 'full',
        options: ['Berlin', 'Hamburg'],
        correctOptionIndex: 0,
      },
      {
        id: 'el-w1',
        activityId: 'act-part-2',
        type: 'writing',
        title: 'Textproduktion',
        instruction: 'Write 120 words.',
        instructionDe: '',
        showGerman: false,
        plannedMinutes: 15,
        points: 30,
        layoutWidth: 'full',
        minWords: 10,
      },
    ];

    const saveDraftRes = await fetch(`${baseUrl}/api/assignments/${created.id}/elements`, {
      method: 'PATCH',
      headers: lecturerHeaders,
      body: JSON.stringify({
        elements,
        activities,
        meta: {
          title: 'TP Aufgabe: Stadtleben',
          category: 'Essays',
          allowedAttempts: 3,
          brief: 'Complete Part 1 and Part 2.',
          instructions: ['Read carefully', 'Write clearly'],
          rubric: [
            { id: 'rc-1', title: 'Content', maxPoints: 60 },
            { id: 'rc-2', title: 'Language', maxPoints: 40 },
          ],
          saveVersionLabel: 'Draft v1',
        },
      }),
    });
    assert.equal(saveDraftRes.status, 200);
    const { assignment: savedDraft } = (await saveDraftRes.json()) as {
      assignment: {
        title: string;
        category: string;
        allowedAttempts: number;
        points: number;
        published: boolean;
        activities?: Array<{ id: string; title: string }>;
        rubric: Array<{ title: string; maxPoints: number }>;
        rubricHash?: string;
      };
    };
    assert.equal(savedDraft.title, 'TP Aufgabe: Stadtleben');
    assert.equal(savedDraft.category, 'Essays');
    assert.equal(savedDraft.allowedAttempts, 3);
    // Manual points preserved (100), NOT overwritten by block sum (40)!
    assert.equal(savedDraft.points, 100);
    assert.equal(savedDraft.published, false);
    assert.equal(savedDraft.activities?.length, 2);
    assert.equal(savedDraft.rubric.length, 2);
    assert.ok(savedDraft.rubricHash && savedDraft.rubricHash.length > 0);

    // 6. Publishing with mismatched rubric sum (rubric=100, points=50) returns 400
    const badPublishRes = await fetch(`${baseUrl}/api/assignments/${created.id}/elements`, {
      method: 'PATCH',
      headers: lecturerHeaders,
      body: JSON.stringify({
        elements,
        activities,
        meta: { points: 50, published: true },
      }),
    });
    assert.equal(badPublishRes.status, 400);

    // 7. Publishing with valid rubric sum (100 === 100) succeeds
    const publishRes = await fetch(`${baseUrl}/api/assignments/${created.id}/elements`, {
      method: 'PATCH',
      headers: lecturerHeaders,
      body: JSON.stringify({
        elements,
        activities,
        meta: { points: 100, published: true, saveVersionLabel: 'Published' },
      }),
    });
    assert.equal(publishRes.status, 200);
    const { assignment: published } = (await publishRes.json()) as {
      assignment: { published: boolean };
    };
    assert.equal(published.published, true);

    // 8. Student now sees assignment in /api/workspace with answer keys stripped
    const studentBootAfter = (await (
      await fetch(`${baseUrl}/api/workspace`, { headers: studentHeaders })
    ).json()) as {
      assignments: Array<{
        id: string;
        activities?: Array<{ id: string }>;
        elements?: Array<{ id: string; correctOptionIndex?: number }>;
      }>;
    };
    const studentAsg = studentBootAfter.assignments.find((a) => a.id === created.id);
    assert.ok(studentAsg);
    assert.equal(studentAsg.activities?.length, 2);
    const mcqForStudent = studentAsg.elements?.find((e) => e.id === 'el-q1');
    assert.equal(mcqForStudent?.correctOptionIndex, undefined);

    // 9. Student submits to published multi-part assignment
    const submitRes = await fetch(`${baseUrl}/api/assignments/${created.id}/submit`, {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({
        mode: 'typed',
        elementAnswers: {
          'el-q1': 0,
          'el-w1': 'Das Leben in der Stadt bietet viele Chancen und Kulturangebote für Studierende.',
        },
      }),
    });
    assert.equal(submitRes.status, 200);

    // 10. Unpublishing or deleting after submission exists returns 409 Conflict
    const unpublishBlocked = await fetch(
      `${baseUrl}/api/assignments/${created.id}/elements`,
      {
        method: 'PATCH',
        headers: lecturerHeaders,
        body: JSON.stringify({
          elements,
          activities,
          meta: { published: false },
        }),
      }
    );
    assert.equal(unpublishBlocked.status, 409);

    const deleteBlocked = await fetch(`${baseUrl}/api/assignments/${created.id}`, {
      method: 'DELETE',
      headers: lecturerHeaders,
    });
    assert.equal(deleteBlocked.status, 409);

    // 11. Deleting a 0-submission draft succeeds
    const draft2Res = await fetch(`${baseUrl}/api/courses/asg-course-1/assignments`, {
      method: 'POST',
      headers: lecturerHeaders,
      body: JSON.stringify({
        title: 'Temporary Draft',
        category: 'Assignments',
        dueDate: '2026-12-25',
        dueTime: '23:59',
        points: 100,
        published: false,
        elements: [],
      }),
    });
    assert.equal(draft2Res.status, 201);
    const { assignment: draft2 } = (await draft2Res.json()) as {
      assignment: { id: string };
    };

    const deleteOk = await fetch(`${baseUrl}/api/assignments/${draft2.id}`, {
      method: 'DELETE',
      headers: lecturerHeaders,
    });
    assert.equal(deleteOk.status, 200);
    const deleteBody = (await deleteOk.json()) as { deleted: boolean; assignmentId: string };
    assert.equal(deleteBody.deleted, true);
    assert.equal(deleteBody.assignmentId, draft2.id);
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server!.close((err) => (err ? reject(err) : resolve()))
      );
    }
    await dbClient.closeDatabase();
  }
});
