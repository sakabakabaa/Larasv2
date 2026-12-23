import test from 'node:test';
import assert from 'node:assert/strict';
import { getJakartaTodayIso } from '../../src/shared/liveClassHelpers.ts';

test('fresh PGlite Express flow covers login, course enrollment, assignment grading, live work, and guest support', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'integration-test-hash-key';
  delete process.env.DATABASE_URL;
  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }] = await Promise.all([
    import('../../server.ts'), import('../db/client.ts'), import('../db/schema.ts'), import('../security.ts'),
  ]);
  await runMigrations();
  const db = getDb();
  const password = 'ValidPass123!';
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' });
  await db.insert(schema.users).values([
    { id: 't10-lecturer', role: 'dosen', name: 'T10 Lecturer', email: 'lecturer-t10@example.test', initials: 'TL', passwordHash: hashPassword(password) },
    { id: 't10-student', role: 'mahasiswa', name: 'T10 Student', email: 'student-t10@example.test', nim: 'T101010', initials: 'TS', passwordHash: hashPassword(password) },
  ]);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const headers = (token?: string) => ({ 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) });
    const login = async (identifier: string) => {
      const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: headers(), body: JSON.stringify({ identifier, password }) });
      assert.equal(response.status, 200);
      return (await response.json() as { token: string }).token;
    };
    const lecturer = await login('lecturer-t10@example.test');
    const student = await login('student-t10@example.test');
    const lecturerCall = (route: string, method = 'GET', body?: unknown) => fetch(`${base}${route}`, { method, headers: headers(lecturer), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const studentCall = (route: string, method = 'GET', body?: unknown) => fetch(`${base}${route}`, { method, headers: headers(student), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

    const courseResponse = await lecturerCall('/api/courses', 'POST', { code: 'T10-101', title: 'Integration Course', semester: 'Test' });
    assert.equal(courseResponse.status, 201);
    const courseId = (await courseResponse.json() as { course: { id: string } }).course.id;
    // New courses start empty: students are enrolled explicitly (here: add existing account by NIM).
    const { eq } = await import('drizzle-orm');
    assert.equal((await db.select().from(schema.enrollments).where(eq(schema.enrollments.courseId, courseId))).length, 0);
    assert.equal((await lecturerCall(`/api/courses/${courseId}/students`, 'POST', { nim: 'T101010' })).status, 201);
    assert.equal((await db.select().from(schema.enrollments).where(eq(schema.enrollments.courseId, courseId))).length, 1);

    const assignmentResponse = await lecturerCall(`/api/courses/${courseId}/assignments`, 'POST', { title: 'Integration Assignment' });
    assert.equal(assignmentResponse.status, 201);
    const assignmentId = (await assignmentResponse.json() as { assignment: { id: string } }).assignment.id;
    const submitted = await studentCall(`/api/assignments/${assignmentId}/submit`, 'POST', { mode: 'typed', textResponse: 'My response' });
    assert.equal(submitted.status, 200);
    const submissionId = (await submitted.json() as { submission: { id: string } }).submission.id;
    assert.equal((await lecturerCall(`/api/submissions/${submissionId}/grade`, 'POST', { score: 84, feedback: 'Good work' })).status, 200);

    const now = new Date();
    const start = new Date(now.getTime() - 5 * 60_000);
    const time = start.toLocaleTimeString('en-US', { timeZone: 'Asia/Jakarta', hour: 'numeric', minute: '2-digit', hour12: true });
    const date = getJakartaTodayIso(start);
    const liveResponse = await lecturerCall(`/api/courses/${courseId}/live-sessions`, 'POST', { title: 'Integration Live', scheduledDate: date, startTime: time });
    assert.equal(liveResponse.status, 201);
    const liveId = (await liveResponse.json() as { session: { id: string } }).session.id;
    assert.equal((await lecturerCall(`/api/live-sessions/${liveId}/publish`, 'POST', { status: 'live' })).status, 200);
    assert.equal((await studentCall(`/api/live-sessions/${liveId}/check-in`, 'POST', {})).status, 200);
    const answer = await studentCall(`/api/live-sessions/${liveId}/answer`, 'POST', { elementId: 'integration', value: 'answer', baseRevision: 0 });
    assert.equal(answer.status, 200);
    assert.equal((await studentCall(`/api/live-sessions/${liveId}/submit`, 'POST', {})).status, 200);

    const { createGuestVerificationToken, hashNim } = await import('../support/crypto.ts');
    const verificationToken = createGuestVerificationToken({ studentId: 't10-student', nimHash: hashNim('T101010') });
    const guestStart = await fetch(`${base}/api/support/guest/start`, { method: 'POST', headers: headers(), body: JSON.stringify({ nim: 'T101010', message: 'Need account help', verificationToken }) });
    assert.equal(guestStart.status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await closeDatabase();
    delete process.env.SUPPORT_HASH_KEY;
  }
});
