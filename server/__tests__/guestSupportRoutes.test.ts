import test from 'node:test';
import assert from 'node:assert/strict';

test('guest support security, privacy, and ownership through Express routes and PGlite', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'route-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }, supportCrypto, { count }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../support/crypto.ts'),
    import('drizzle-orm'),
  ]);
  await runMigrations();
  const db = getDb();
  await db.insert(schema.users).values([
    { id: 'admin-a', role: 'admin', name: 'Admin A', email: 'admin-a@example.test', initials: 'AA' },
    { id: 'lecturer-a', role: 'dosen', name: 'Lecturer A', email: 'lecturer-a@example.test', initials: 'LA' },
    { id: 'lecturer-b', role: 'dosen', name: 'Lecturer B', email: 'lecturer-b@example.test', initials: 'LB' },
    { id: 'student-a', role: 'mahasiswa', name: 'Student A', email: 'student-a@example.test', nim: '12345678', initials: 'SA' },
  ]);
  await db.insert(schema.courses).values({
    id: 'course-a', lecturerId: 'lecturer-a', code: 'SUP-101', title: 'Support test', instructor: 'Lecturer A', semester: 'Test',
    coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {},
  });
  await db.insert(schema.enrollments).values({ id: 'enrollment-a', courseId: 'course-a', studentId: 'student-a', status: 'active' });
  const adminSession = await createSession('admin-a');
  const lecturerSession = await createSession('lecturer-a');
  const otherSession = await createSession('lecturer-b');
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const headers = (token: string) => ({ 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
  const guestHeaders = { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' };
  const jsonSize = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
  const post = (route: string, body: unknown, headersArg = guestHeaders) => fetch(`${base}${route}`, { method: 'POST', headers: headersArg, body: JSON.stringify(body) });
  try {
    const startDetailed = async (nim: string, message = 'Need help with my account.') => {
      const response = await post('/api/support/guest/start', { nim, message });
      assert.equal(response.status, 200);
      const body = await response.json() as { ref: string; token: string };
      return { body, size: jsonSize(body) };
    };
    const start = async (nim: string, message?: string) => (await startDetailed(nim, message)).body;
    const knownStart = await startDetailed('12345678', 'password: StartSecret!');
    const known = knownStart.body;
    const knownThread = await db.select().from(schema.guestSupportThreads).where((await import('drizzle-orm')).eq(schema.guestSupportThreads.ref, known.ref));
    const knownStartMessage = await db.select().from(schema.guestSupportMessages).where((await import('drizzle-orm')).eq(schema.guestSupportMessages.threadId, knownThread[0].id));
    assert.match(knownStartMessage[0].body, /\[dihapus\]/);
    assert.doesNotMatch(knownStartMessage[0].body, /StartSecret/);
    const second = await start('12345678');
    assert.notEqual(second.ref, known.ref, 'same-NIM starts create distinct threads');
    assert.notEqual(second.token, known.token);
    assert.deepEqual(Object.keys(known).sort(), ['ref', 'token']);

    const unknownBefore = await db.select({ value: count() }).from(schema.guestSupportThreads);
    const unknownMessagesBefore = await db.select({ value: count() }).from(schema.guestSupportMessages);
    const unknownEventsBefore = await db.select({ value: count() }).from(schema.supportEvents).where((await import('drizzle-orm')).eq(schema.supportEvents.kind, 'chat_unknown_nim'));
    const unknownStart = await startDetailed('87654321');
    const unknown = unknownStart.body;
    assert.deepEqual(Object.keys(knownStart.body).sort(), Object.keys(unknownStart.body).sort());
    assert.equal(knownStart.size, unknownStart.size, 'known and unknown start responses have the same serialized size');
    const unknownAfter = await db.select({ value: count() }).from(schema.guestSupportThreads);
    const unknownMessagesAfter = await db.select({ value: count() }).from(schema.guestSupportMessages);
    const unknownEventsAfter = await db.select({ value: count() }).from(schema.supportEvents).where((await import('drizzle-orm')).eq(schema.supportEvents.kind, 'chat_unknown_nim'));
    assert.equal(unknownAfter[0].value, unknownBefore[0].value);
    assert.equal(unknownMessagesAfter[0].value, unknownMessagesBefore[0].value);
    assert.equal(Number(unknownEventsAfter[0].value) - Number(unknownEventsBefore[0].value), 1);

    const poll = async (session: { ref: string; token: string }) => {
      const response = await fetch(`${base}/api/support/guest/poll?ref=${encodeURIComponent(session.ref)}`, { headers: { 'X-Support-Token': session.token } });
      assert.equal(response.status, 200);
      return response.json() as Promise<{ status: string; messages: { body: string }[] }>;
    };
    const knownPoll = await poll(known);
    const unknownPoll = await poll(unknown);
    assert.deepEqual(knownPoll, { status: 'open', messages: [] });
    assert.deepEqual(unknownPoll, { status: 'open', messages: [] });
    assert.equal(jsonSize(knownPoll), jsonSize(unknownPoll));
    assert.equal((await fetch(`${base}/api/support/guest/poll?ref=${known.ref}`)).status, 400, 'missing token is rejected before rate bucketing');
    assert.equal((await fetch(`${base}/api/support/guest/poll?ref=${known.ref}&ref=other`, { headers: { 'X-Support-Token': known.token } })).status, 400);

    const send = async (session: { ref: string; token: string }, message: string) => {
      const response = await post('/api/support/guest/message', { ...session, message });
      assert.equal(response.status, 200);
      return response.json() as Promise<{ message: { body: string }; statusNotice: string }>;
    };
    const knownMessage = await send(known, 'My password is Sup3r$ecret! and bearer Bearer abcdefghijklmnopqrstuvwxyz');
    const unknownMessage = await send(unknown, 'My password is Sup3r$ecret! and bearer Bearer abcdefghijklmnopqrstuvwxyz');
    assert.deepEqual(Object.keys(knownMessage).sort(), ['message', 'statusNotice']);
    assert.deepEqual(Object.keys(unknownMessage).sort(), ['message', 'statusNotice']);
    assert.equal(jsonSize(knownMessage), jsonSize(unknownMessage));
    assert.match(knownMessage.message.body, /\[dihapus\]/);
    assert.doesNotMatch(knownMessage.message.body, /Sup3r\$ecret|abcdefghijklmnopqrstuvwxyz/);
    assert.deepEqual(await poll(unknown), { status: 'open', messages: [] });

    const oversizedStart = await post('/api/support/guest/start', { nim: '12345678', message: 'x'.repeat(4001) });
    assert.equal(oversizedStart.status, 400);
    const oversizedMessage = await post('/api/support/guest/message', { ...known, message: 'x'.repeat(4001) });
    assert.equal(oversizedMessage.status, 400);
    const overBodyLimit = await post('/api/support/guest/message', { ...known, message: 'x'.repeat(33_000) });
    assert.equal(overBodyLimit.status, 413);

    const third = await start('12345678');
    const fourth = await start('12345678');
    assert.notEqual(third.ref, fourth.ref);
    const nimHash = supportCrypto.hashNim('12345678');
    const rowsForNim = await db.select().from(schema.guestSupportThreads).where((await import('drizzle-orm')).eq(schema.guestSupportThreads.nimHash, nimHash));
    assert.equal(rowsForNim.length, 4);
    assert.deepEqual(rowsForNim.map((row) => row.status).sort(), ['held', 'open', 'open', 'open']);
    assert.ok(rowsForNim.every((row) => typeof row.ipHash === 'string' && row.ipHash.length === 64));
    assert.deepEqual(await poll(known), { status: 'open', messages: [] }, 'the first token remains valid after another start');
    assert.deepEqual(await poll(second), { status: 'open', messages: [] });

    await db.insert(schema.users).values(Array.from({ length: 17 }, (_, index) => ({
      id: `ip-student-${index}`, role: 'mahasiswa', name: `IP Student ${index}`, email: `ip-student-${index}@example.test`, nim: `223456${String(index).padStart(2, '0')}`, initials: 'IS',
    })));
    for (let index = 0; index < 16; index += 1) await start(`223456${String(index).padStart(2, '0')}`);
    const twentyFirst = await start('22345616');
    const ipCapRows = await db.select().from(schema.guestSupportThreads).where((await import('drizzle-orm')).eq(schema.guestSupportThreads.nimHash, supportCrypto.hashNim('22345616')));
    assert.equal(ipCapRows.length, 1);
    assert.equal(ipCapRows[0].status, 'held', 'the 21st open or held thread from an IP is held');

    for (let index = 0; index < 58; index += 1) {
      assert.equal((await post('/api/support/guest/message', { ...unknown, message: 'rate limit probe' })).status, 200);
    }
    assert.equal((await post('/api/support/guest/message', { ...unknown, message: 'rate limit probe' })).status, 429);
    assert.equal((await post('/api/support/guest/message', { ...unknown, message: 'x'.repeat(4001) })).status, 400, 'length validation precedes exhausted rate limit');

    assert.equal((await fetch(`${base}/api/support/inbox`, { headers: headers(lecturerSession.token) })).status, 403);
    assert.equal((await fetch(`${base}/api/support/inbox`, { headers: headers(otherSession.token) })).status, 403);
    assert.equal((await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/reply`, { body: 'Blocked' }, headers(lecturerSession.token))).status, 403);
    assert.equal((await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/action`, { action: 'verify' }, headers(lecturerSession.token))).status, 403);
    assert.equal((await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/reset-link`, {}, headers(lecturerSession.token))).status, 403);

    const inbox = await fetch(`${base}/api/support/inbox`, { headers: headers(adminSession.token) });
    assert.equal(inbox.status, 200);
    const inboxData = await inbox.json() as { conversations: { id: string; status: string }[] };
    assert.equal(inboxData.conversations.length, 21);
    assert.equal(inboxData.conversations.find((conversation) => conversation.id === fourth.ref)?.status, 'held');
    assert.equal(inboxData.conversations.some((conversation) => conversation.id === unknown.ref), false);

    const reply = await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/reply`, { body: 'Reply on the first thread.' }, headers(adminSession.token));
    assert.equal(reply.status, 200);
    assert.equal((await poll(known)).messages.length, 1);
    assert.equal((await poll(second)).messages.length, 0, 'the second start cannot read replies from the first thread');

    const resetBeforeVerify = await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/reset-link`, {}, headers(adminSession.token));
    assert.equal(resetBeforeVerify.status, 404);
    const verify = await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/action`, { action: 'verify' }, headers(adminSession.token));
    assert.equal(verify.status, 200);
    assert.equal((await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/action`, { action: 'release' }, headers(adminSession.token))).status, 200);
    assert.equal((await db.select().from(schema.guestSupportThreads).where((await import('drizzle-orm')).eq(schema.guestSupportThreads.ref, known.ref)))[0].status, 'held');
    assert.equal((await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/action`, { action: 'claim' }, headers(adminSession.token))).status, 200);
    assert.equal((await db.select().from(schema.guestSupportThreads).where((await import('drizzle-orm')).eq(schema.guestSupportThreads.ref, known.ref)))[0].status, 'open');
    const resetAdmin = await post(`/api/support/inbox/${encodeURIComponent(known.ref)}/reset-link`, {}, headers(adminSession.token));
    assert.equal(resetAdmin.status, 200);
    assert.ok((await resetAdmin.json() as { token?: string }).token);

    const key = process.env.SUPPORT_HASH_KEY;
    delete process.env.SUPPORT_HASH_KEY;
    assert.equal((await post('/api/support/guest/start', { nim: '12345678', message: 'hello' })).status, 503);
    assert.equal((await fetch(`${base}/api/support/guest/poll?ref=${known.ref}`, { headers: { 'X-Support-Token': known.token } })).status, 503);
    assert.equal((await post('/api/support/guest/message', { ...known, message: 'hello' })).status, 503);
    process.env.SUPPORT_HASH_KEY = '   ';
    assert.equal((await post('/api/support/guest/start', { nim: '12345678', message: 'hello' })).status, 503);
    assert.equal((await fetch(`${base}/api/support/guest/poll?ref=${known.ref}`, { headers: { 'X-Support-Token': known.token } })).status, 503);
    assert.equal((await post('/api/support/guest/message', { ...known, message: 'hello' })).status, 503);
    process.env.SUPPORT_HASH_KEY = key;

    await db.insert(schema.chatThreads).values({
      id: 'legacy-guest-chat', kind: 'guest', title: 'Legacy guest', subtitle: 'Guest', courseId: null, courseCode: null,
      studentId: 'student-a', studentNim: '12345678', participantIds: ['student-a'], updatedAtLabel: 'Today', updatedAtMs: Date.now(), unreadByGuest: 0,
    });
    const chatThreads = await fetch(`${base}/api/chat/threads`, { headers: headers(lecturerSession.token) });
    assert.equal(chatThreads.status, 200);
    assert.equal(((await chatThreads.json()) as { threads: { id: string }[] }).threads.some((thread) => thread.id === 'legacy-guest-chat'), false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await closeDatabase();
    delete process.env.SUPPORT_HASH_KEY;
  }
});
