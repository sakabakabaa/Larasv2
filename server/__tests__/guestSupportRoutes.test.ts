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
    /** Same token the name check returns, without repeating its two requests here. */
    const verifiedToken = async (nim: string) => {
      const [row] = await db.select().from(schema.users).where((await import('drizzle-orm')).eq(schema.users.nim, nim));
      return supportCrypto.createGuestVerificationToken({ studentId: row.id, nimHash: supportCrypto.hashNim(nim) });
    };
    const startDetailed = async (nim: string, message = 'Need help with my account.') => {
      const response = await post('/api/support/guest/start', { nim, message, verificationToken: await verifiedToken(nim) });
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

    // Without the name check no ticket is created, and the answer does not show whether the NIM exists.
    const ticketsBefore = await db.select({ value: count() }).from(schema.guestSupportThreads);
    const refusals = await Promise.all(
      ['12345678', '87654321'].map(async (nim) => {
        const response = await post('/api/support/guest/start', { nim, message: 'Let me in' });
        return { status: response.status, body: await response.json() };
      })
    );
    assert.equal(refusals[0].status, 403);
    assert.deepEqual(refusals[0], refusals[1]);
    const ticketsAfter = await db.select({ value: count() }).from(schema.guestSupportThreads);
    assert.equal(ticketsAfter[0].value, ticketsBefore[0].value);
    // A made-up session must behave like a real one on the later routes.
    const unknown = { ref: `gs-${(await import('node:crypto')).randomUUID()}`, token: supportCrypto.createPhantomToken() };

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

test('guest two-step NIM check, redacted name challenge, and verified ticket start', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'verify-gate-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { eq }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('drizzle-orm'),
  ]);
  await runMigrations();
  const db = getDb();
  await db.insert(schema.users).values([
    {
      id: 'student-verify-1',
      role: 'mahasiswa',
      name: 'Alya Putri',
      email: 'alya.putri@example.test',
      nim: '2309901',
      initials: 'AP',
    },
    {
      id: 'lecturer-verify-1',
      role: 'dosen',
      name: 'Dr. Budi',
      email: 'budi@example.test',
      nim: '9990001',
      initials: 'DB',
    },
  ]);

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const guestHeaders = { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' };
  const post = (route: string, body: unknown) =>
    fetch(`${base}${route}`, { method: 'POST', headers: guestHeaders, body: JSON.stringify(body) });

  try {
    // 1. Unknown NIM is blocked cleanly
    const unknownRes = await post('/api/support/guest/check-nim', { nim: '0000000' });
    assert.equal(unknownRes.status, 200);
    assert.deepEqual(await unknownRes.json(), { found: false });

    // 2. Non-student NIM is also not returned
    const lecturerRes = await post('/api/support/guest/check-nim', { nim: '9990001' });
    assert.equal(lecturerRes.status, 200);
    assert.deepEqual(await lecturerRes.json(), { found: false });

    // 3. Valid student NIM returns redacted name + challengeToken without exposing raw full name
    const checkRes = await post('/api/support/guest/check-nim', { nim: '2309901' });
    assert.equal(checkRes.status, 200);
    const checkRaw = await checkRes.text();
    assert.doesNotMatch(checkRaw, /Alya Putri/i);
    const checkBody = JSON.parse(checkRaw) as {
      found: boolean;
      maskedName: string;
      challengeToken: string;
      maxAttempts: number;
    };
    assert.equal(checkBody.found, true);
    assert.equal(checkBody.maskedName, 'A*** P****');
    assert.equal(checkBody.maxAttempts, 5);
    assert.ok(checkBody.challengeToken);

    // 4. Wrong full name fails and decrements remaining attempts without revealing the real name
    const wrongRes = await post('/api/support/guest/verify-name', {
      challengeToken: checkBody.challengeToken,
      fullName: 'Alya Pratama',
    });
    assert.equal(wrongRes.status, 200);
    assert.deepEqual(await wrongRes.json(), { verified: false, remainingAttempts: 4 });

    // 5. Case-insensitive and extra-spaces-ignored full name passes
    const passRes = await post('/api/support/guest/verify-name', {
      challengeToken: checkBody.challengeToken,
      fullName: '   aLyA     pUtRi  ',
    });
    assert.equal(passRes.status, 200);
    const passBody = (await passRes.json()) as {
      verified: boolean;
      verificationToken: string;
      displayName: string;
      nim: string;
    };
    assert.equal(passBody.verified, true);
    assert.equal(passBody.displayName, 'Alya Putri');
    assert.equal(passBody.nim, '2309901');
    assert.ok(passBody.verificationToken);

    // 6. Tampered or mismatched verification token is rejected on guest/start
    const tamperedRes = await post('/api/support/guest/start', {
      nim: '2309901',
      message: 'Need password reset',
      verificationToken: `${passBody.verificationToken}tampered`,
    });
    assert.equal(tamperedRes.status, 403);

    // 7. Valid verification token creates a ticket with topic category and subject
    const startRes = await post('/api/support/guest/start', {
      nim: '2309901',
      message: 'Saya lupa kata sandi akun mahasiswa.',
      verificationToken: passBody.verificationToken,
      category: 'akun',
      subject: 'Lupa kata sandi atau akun terkunci',
    });
    assert.equal(startRes.status, 200);
    const startBody = (await startRes.json()) as { ref: string; token: string };
    assert.ok(startBody.ref.startsWith('gs-'));
    const [threadRow] = await db
      .select()
      .from(schema.guestSupportThreads)
      .where(eq(schema.guestSupportThreads.ref, startBody.ref));
    assert.equal(threadRow.category, 'akun');
    assert.equal(threadRow.subject, 'Lupa kata sandi atau akun terkunci');
    assert.equal(threadRow.studentId, 'student-verify-1');

    // 8. Five wrong attempts lock a fresh challenge with 429 on the 6th try
    const freshCheck = (await (
      await post('/api/support/guest/check-nim', { nim: '2309901' })
    ).json()) as { challengeToken: string };
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await post('/api/support/guest/verify-name', {
        challengeToken: freshCheck.challengeToken,
        fullName: `Wrong Name ${attempt}`,
      });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        verified: false,
        remainingAttempts: 5 - attempt,
      });
    }
    const lockedRes = await post('/api/support/guest/verify-name', {
      challengeToken: freshCheck.challengeToken,
      fullName: 'Alya Putri',
    });
    assert.equal(lockedRes.status, 429);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await closeDatabase();
    delete process.env.SUPPORT_HASH_KEY;
  }
});

