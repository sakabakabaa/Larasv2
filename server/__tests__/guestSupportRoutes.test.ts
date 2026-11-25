import test from 'node:test';
import assert from 'node:assert/strict';

test('guest support routes hide unknown NIMs, isolate lecturer ownership, and preserve response shapes', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'route-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }, supportCrypto] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../support/crypto.ts'),
  ]);
  await runMigrations();
  const db = getDb();
  await db.insert(schema.users).values([
    { id: 'lecturer-a', role: 'dosen', name: 'Lecturer A', email: 'lecturer-a@example.test', initials: 'LA' },
    { id: 'lecturer-b', role: 'dosen', name: 'Lecturer B', email: 'lecturer-b@example.test', initials: 'LB' },
    { id: 'student-a', role: 'mahasiswa', name: 'Student A', email: 'student-a@example.test', nim: '12345678', initials: 'SA' },
  ]);
  await db.insert(schema.courses).values({
    id: 'course-a', lecturerId: 'lecturer-a', code: 'SUP-101', title: 'Support test', instructor: 'Lecturer A', semester: 'Test',
    coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {},
  });
  await db.insert(schema.enrollments).values({ id: 'enrollment-a', courseId: 'course-a', studentId: 'student-a', status: 'active' });
  const lecturerSession = await createSession('lecturer-a');
  const otherSession = await createSession('lecturer-b');
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const headers = (token: string) => ({ 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
  const jsonSize = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
  try {
    const start = async (nim: string) => {
      const response = await fetch(`${base}/api/support/guest/start`, { method: 'POST', headers: { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' }, body: JSON.stringify({ nim, message: 'Need help with my account.' }) });
      assert.equal(response.status, 200);
      return response.json() as Promise<{ ref: string; token: string }>;
    };
    let known = await start('12345678');
    const knownAgain = await start('12345678');
    assert.equal(knownAgain.ref, known.ref);
    assert.notEqual(knownAgain.token, known.token);
    known = knownAgain;
    const unknown = await start('87654321');
    assert.deepEqual(Object.keys(known).sort(), ['ref', 'token']);
    assert.deepEqual(Object.keys(unknown).sort(), ['ref', 'token']);
    assert.equal(jsonSize(known), jsonSize(unknown));

    const poll = async (session: { ref: string; token: string }) => {
      const response = await fetch(`${base}/api/support/guest/poll?ref=${encodeURIComponent(session.ref)}`, { headers: { 'X-Support-Token': session.token } });
      assert.equal(response.status, 200);
      return response.json();
    };
    const knownPoll = await poll(known);
    const unknownPoll = await poll(unknown);
    assert.deepEqual(knownPoll, { status: 'open', messages: [] });
    assert.deepEqual(unknownPoll, { status: 'open', messages: [] });
    assert.equal(jsonSize(knownPoll), jsonSize(unknownPoll));

    const send = async (session: { ref: string; token: string }) => {
      const response = await fetch(`${base}/api/support/guest/message`, { method: 'POST', headers: { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' }, body: JSON.stringify({ ...session, message: 'Can you help?' }) });
      assert.equal(response.status, 200);
      return response.json();
    };
    const knownMessage = await send(known);
    const unknownMessage = await send(unknown);
    assert.deepEqual(Object.keys(knownMessage).sort(), ['message', 'statusNotice']);
    assert.deepEqual(Object.keys(unknownMessage).sort(), ['message', 'statusNotice']);
    assert.equal(Math.abs(jsonSize(knownMessage) - jsonSize(unknownMessage)) <= 8, true);
    assert.deepEqual(await poll(unknown), { status: 'open', messages: [] });

    const knownNimHash = supportCrypto.hashNim('12345678');
    await db.insert(schema.guestSupportThreads).values([0, 1, 2].map((i) => ({
      id: `cap-thread-${i}`, ref: `cap-ref-${i}`, tokenHash: supportCrypto.hashGuestToken(`cap-token-${i}`), nimHash: knownNimHash, studentId: 'student-a', status: 'open',
    })));
    const held = await start('12345678');
    assert.notEqual(held.ref, known.ref);
    assert.deepEqual(await poll(held), { status: 'open', messages: [] });

    const inbox = await fetch(`${base}/api/support/inbox`, { headers: headers(lecturerSession.token) });
    assert.equal(inbox.status, 200);
    const inboxData = await inbox.json() as { conversations: { id: string }[] };
    assert.equal(inboxData.conversations.length, 5);
    assert.equal(inboxData.conversations.some((conversation) => conversation.id === unknown.ref), false);
    const ref = known.ref;
    const read = await fetch(`${base}/api/support/inbox/${encodeURIComponent(ref)}/action`, { method: 'POST', headers: headers(lecturerSession.token), body: JSON.stringify({ action: 'verify' }) });
    assert.equal(read.status, 200);
    const reset = await fetch(`${base}/api/support/inbox/${encodeURIComponent(ref)}/reset-link`, { method: 'POST', headers: headers(otherSession.token), body: '{}' });
    assert.equal(reset.status, 404);
    const phantomRoute = await fetch(`${base}/api/support/inbox/${encodeURIComponent(unknown.ref)}/action`, { method: 'POST', headers: headers(lecturerSession.token), body: JSON.stringify({ action: 'resolve' }) });
    assert.equal(phantomRoute.status, 404);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await closeDatabase();
    delete process.env.SUPPORT_HASH_KEY;
  }
});
