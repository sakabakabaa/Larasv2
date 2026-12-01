import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';

test('Chat threads are scoped: course chats to the owner and enrolled students, DMs to participants', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'chat-thread-access-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations }, schema, { hashPassword }, { createCourseRecord }, supportRepo] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../security.ts'),
    import('../repositories/coursesRepo.ts'),
    import('../repositories/supportRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const password = 'ValidPass123!';
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' }).onConflictDoNothing();
  await db.insert(schema.users).values([
    { id: 'cta-lec-a', role: 'dosen', name: 'Dr. Owner', email: 'cta-lec-a@example.test', initials: 'DO', passwordHash: hashPassword(password) },
    { id: 'cta-lec-b', role: 'dosen', name: 'Dr. Other', email: 'cta-lec-b@example.test', initials: 'DT', passwordHash: hashPassword(password) },
    { id: 'cta-s1', role: 'mahasiswa', name: 'Enrolled Student', email: 'cta-s1@example.test', nim: '30270001', initials: 'ES', passwordHash: hashPassword(password) },
    { id: 'cta-s2', role: 'mahasiswa', name: 'Outside Student', email: 'cta-s2@example.test', nim: '30270002', initials: 'OS', passwordHash: hashPassword(password) },
  ]);
  const course = await createCourseRecord({ lecturerId: 'cta-lec-a', instructorName: 'Dr. Owner', code: 'CTA101', title: 'Chat Scope', semester: 'Ganjil 2026/2027' });
  await db.insert(schema.enrollments).values({ id: 'cta-enr-1', courseId: course.id, studentId: 'cta-s1', status: 'active' });
  const allUsers = await db.select().from(schema.users);
  const courseThread = await supportRepo.createCourseChatThread({
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    participantIds: allUsers.map((u) => u.id),
  });
  // A DM between lecturer A and student 1.
  const { findUserById } = await import('../repositories/usersRepo.ts');
  const dmThread = (await supportRepo.getOrCreateDmThread((await findUserById('cta-lec-a'))!, (await findUserById('cta-s1'))!)).thread;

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
      const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: headers(), body: JSON.stringify({ identifier, password }) });
      assert.equal(res.status, 200);
      return ((await res.json()) as { token: string }).token;
    };
    const tokens = {
      owner: await login('cta-lec-a@example.test'),
      other: await login('cta-lec-b@example.test'),
      enrolled: await login('cta-s1@example.test'),
      outsider: await login('cta-s2@example.test'),
    };
    const threadIds = async (token: string) => {
      const res = await fetch(`${base}/api/chat/threads`, { headers: headers(token) });
      assert.equal(res.status, 200);
      return ((await res.json()) as { threads: Array<{ id: string }> }).threads.map((t) => t.id).sort();
    };

    // Listing
    assert.deepEqual(await threadIds(tokens.owner), [courseThread.id, dmThread.id].sort());
    assert.deepEqual(await threadIds(tokens.enrolled), [courseThread.id, dmThread.id].sort());
    assert.deepEqual(await threadIds(tokens.other), [], 'a lecturer who neither owns the course nor is in the DM sees nothing');
    assert.deepEqual(await threadIds(tokens.outsider), [], 'a student who is not enrolled sees nothing');

    // Posting
    const post = (token: string, threadId: string) =>
      fetch(`${base}/api/chat/threads/${threadId}/messages`, { method: 'POST', headers: headers(token), body: JSON.stringify({ body: 'hello' }) });
    assert.equal((await post(tokens.owner, courseThread.id)).status, 200);
    assert.equal((await post(tokens.enrolled, courseThread.id)).status, 200);
    assert.equal((await post(tokens.other, courseThread.id)).status, 404);
    assert.equal((await post(tokens.outsider, courseThread.id)).status, 404);
    assert.equal((await post(tokens.other, dmThread.id)).status, 404);
    assert.equal((await post(tokens.outsider, dmThread.id)).status, 404);

    // A student who is dropped loses access immediately.
    await db.update(schema.enrollments).set({ status: 'dropped' }).where(eq(schema.enrollments.id, 'cta-enr-1'));
    assert.equal((await post(tokens.enrolled, courseThread.id)).status, 404);
    assert.deepEqual(await threadIds(tokens.enrolled), [dmThread.id]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
