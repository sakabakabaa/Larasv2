import test from 'node:test';
import assert from 'node:assert/strict';
import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { courses, courseFiles, enrollments, users } from '../db/schema.ts';
import * as filesRepo from '../repositories/filesRepo.ts';

test('file soft delete hides it from lists and AI context, then restores it', async (t) => {
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  await runMigrations();
  t.after(async () => closeDatabase());
  const db = getDb();
  await db.insert(users).values({ id: 'f-lecturer', role: 'dosen', name: 'Lecturer', email: 'f@example.test', initials: 'F', passwordHash: 'hash', emailVerified: true });
  await db.insert(courses).values({ id: 'f-course', lecturerId: 'f-lecturer', code: 'F', title: 'Files', instructor: 'Lecturer', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
  await db.insert(courseFiles).values({ id: 'f-file', courseId: 'f-course', name: 'Notes', kind: 'doc', size: '1 KB', sizeBytes: 10, mimeType: 'text/plain', uploadedAt: 'Now', extractedText: 'trusted', attachedToAI: true, tags: [], versions: [], trashed: false });
  assert.equal((await filesRepo.listCourseContextFiles('f-course')).length, 1);
  const deleted = await filesRepo.softDeleteFileRecord('f-file');
  assert.ok(deleted?.deletedAt);
  assert.equal((await filesRepo.listFilesForCourses(['f-course'])).length, 0);
  assert.equal((await filesRepo.listCourseContextFiles('f-course')).length, 0);
  await filesRepo.restoreFileRecord('f-file');
  assert.equal((await filesRepo.listCourseContextFiles('f-course')).length, 1);
});

test('file soft delete/restore routes enforce ownership and AI retrieval uses only that course context files with sources', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  let server: ReturnType<typeof app.listen> | undefined;
  const originalFetch = globalThis.fetch;
  try {
    await runMigrations();
    const db = getDb();
    await db.insert(users).values([
      { id: 't9-owner', role: 'dosen', name: 'Owner', email: 't9-owner@example.test', initials: 'O', passwordHash: 'hash', emailVerified: true },
      { id: 't9-other', role: 'dosen', name: 'Other', email: 't9-other@example.test', initials: 'X', passwordHash: 'hash', emailVerified: true },
      { id: 't9-student', role: 'mahasiswa', name: 'Student', email: 't9-student@example.test', nim: '900001', initials: 'S', passwordHash: 'hash', emailVerified: true },
    ]);
    await db.insert(courses).values([
      { id: 't9-c1', lecturerId: 't9-owner', code: 'C1', title: 'Course 1', instructor: 'Owner', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: { enabled: true, dailyMessageLimit: 5, usedToday: 0, hintsOnly: false, allowedFeatures: ['assistant'] } },
      { id: 't9-c2', lecturerId: 't9-owner', code: 'C2', title: 'Course 2', instructor: 'Owner', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: { enabled: true, dailyMessageLimit: 5, usedToday: 0, hintsOnly: false, allowedFeatures: ['assistant'] } },
    ]);
    await db.insert(enrollments).values({ id: 't9-enr', courseId: 't9-c1', studentId: 't9-student', status: 'active' });
    await db.insert(courseFiles).values([
      { id: 't9-f-active', courseId: 't9-c1', name: 'Syllabus.txt', kind: 'doc', size: '1 KB', sizeBytes: 20, mimeType: 'text/plain', uploadedAt: 'Now', extractedText: 'Course1 active trusted content.', attachedToAI: true, tags: [], versions: [], trashed: false },
      { id: 't9-f-unattached', courseId: 't9-c1', name: 'Private.txt', kind: 'doc', size: '1 KB', sizeBytes: 20, mimeType: 'text/plain', uploadedAt: 'Now', extractedText: 'UNATTACHED_SECRET_TEXT', attachedToAI: false, tags: [], versions: [], trashed: false },
      { id: 't9-f-other-course', courseId: 't9-c2', name: 'OtherCourse.txt', kind: 'doc', size: '1 KB', sizeBytes: 20, mimeType: 'text/plain', uploadedAt: 'Now', extractedText: 'OTHER_COURSE_SECRET_TEXT', attachedToAI: true, tags: [], versions: [], trashed: false },
    ]);

    const ownerSess = await createSession('t9-owner');
    const otherSess = await createSession('t9-other');
    const studentSess = await createSession('t9-student');

    const capturedPrompts: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('generativelanguage.googleapis.com')) {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        capturedPrompts.push(bodyText);
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Grounded answer' }] } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    server = app.listen(0);
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const base = `http://127.0.0.1:${addr.port}`;
    const hdr = (token: string) => ({ 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

    // Ownership checks for delete and restore
    assert.equal((await fetch(`${base}/api/files/t9-f-active`, { method: 'DELETE', headers: hdr(otherSess.token) })).status, 403);
    assert.equal((await fetch(`${base}/api/files/t9-f-active`, { method: 'DELETE', headers: hdr(studentSess.token) })).status, 403);

    // Soft delete hides from list, download-url, and AI retrieval
    assert.equal((await fetch(`${base}/api/files/t9-f-active`, { method: 'DELETE', headers: hdr(ownerSess.token) })).status, 200);
    const listWhileDeleted = await (await fetch(`${base}/api/courses/t9-c1/files`, { headers: hdr(ownerSess.token) })).json() as { files: Array<{ id: string }> };
    assert.equal(listWhileDeleted.files.some((f) => f.id === 't9-f-active'), false);
    assert.equal((await fetch(`${base}/api/files/t9-f-active/download-url`, { headers: hdr(ownerSess.token) })).status, 404);

    // AI retrieval while deleted sees zero files for t9-c1
    const aiWhileDeleted = await fetch(`${base}/api/ai/lecturer-assistant`, {
      method: 'POST',
      headers: hdr(ownerSess.token),
      body: JSON.stringify({ courseId: 't9-c1', message: 'Summarize course' }),
    });
    assert.equal(aiWhileDeleted.status, 200);
    const deletedAiJson = await aiWhileDeleted.json() as { sources: unknown[] };
    assert.deepEqual(deletedAiJson.sources, []);
    assert.doesNotMatch(capturedPrompts[0] ?? '', /Course1 active trusted content|UNATTACHED_SECRET_TEXT|OTHER_COURSE_SECRET_TEXT/);

    // Ownership checks on restore
    assert.equal((await fetch(`${base}/api/files/t9-f-active/restore`, { method: 'POST', headers: hdr(otherSess.token) })).status, 403);
    assert.equal((await fetch(`${base}/api/files/t9-f-active/restore`, { method: 'POST', headers: hdr(studentSess.token) })).status, 403);
    assert.equal((await fetch(`${base}/api/files/unknown-id/restore`, { method: 'POST', headers: hdr(ownerSess.token) })).status, 404);

    // Restore makes file visible again and included in AI retrieval + sources
    const restoreRes = await fetch(`${base}/api/files/t9-f-active/restore`, { method: 'POST', headers: hdr(ownerSess.token) });
    assert.equal(restoreRes.status, 200);
    const listAfterRestore = await (await fetch(`${base}/api/courses/t9-c1/files`, { headers: hdr(ownerSess.token) })).json() as { files: Array<{ id: string }> };
    assert.equal(listAfterRestore.files.some((f) => f.id === 't9-f-active'), true);

    const aiAfterRestore = await fetch(`${base}/api/ai/student-help`, {
      method: 'POST',
      headers: hdr(studentSess.token),
      body: JSON.stringify({ courseId: 't9-c1', mode: 'assistant', prompt: 'What is in the syllabus?' }),
    });
    assert.equal(aiAfterRestore.status, 200);
    const studentAiJson = await aiAfterRestore.json() as { sources: Array<{ fileId: string; fileName: string; section: string }> };
    assert.equal(studentAiJson.sources.length, 1);
    assert.equal(studentAiJson.sources[0].fileId, 't9-f-active');
    assert.equal(studentAiJson.sources[0].fileName, 'Syllabus.txt');
    assert.match(studentAiJson.sources[0].section, /Course1 active trusted content/);
    assert.match(capturedPrompts[1] ?? '', /Course1 active trusted content/);
    assert.doesNotMatch(capturedPrompts[1] ?? '', /UNATTACHED_SECRET_TEXT|OTHER_COURSE_SECRET_TEXT/);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.GEMINI_API_KEY;
    if (server) await new Promise<void>((resolve, reject) => server!.close((err) => err ? reject(err) : resolve()));
    await closeDatabase();
  }
});
