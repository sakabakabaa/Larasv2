import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('Migration 0011 preserves populated 0010 guest support rows, backfills pipeline fields, and is idempotent on re-run', async () => {
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const entries = fs.readdirSync(drizzleDir);
  const mig0011 = entries.find((e) => e.startsWith('0011_') && e.endsWith('.sql'));
  assert.ok(mig0011, 'Expected drizzle/0011_*.sql migration file to exist');

  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/_journal.json'), 'utf8')
  ) as { entries: Array<{ idx: number; tag: string }> };
  assert.ok(journal.entries.some((e) => e.idx === 11), 'Expected migration 0011 in _journal.json');

  const snap0010 = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/0010_snapshot.json'), 'utf8')
  ) as { id: string };
  const snap0011 = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta/0011_snapshot.json'), 'utf8')
  ) as { prevId: string };
  assert.equal(snap0011.prevId, snap0010.id, '0011 snapshot prevId must chain from 0010');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'laras-mig-0010-'));
  const pg = new PGlite();
  try {
    fs.mkdirSync(path.join(tmpDir, 'meta'), { recursive: true });
    for (const file of entries) {
      if (/^00(0[0-9]|10)_.*\.sql$/.test(file)) {
        fs.copyFileSync(path.join(drizzleDir, file), path.join(tmpDir, file));
      }
    }
    const journalRaw = JSON.parse(
      fs.readFileSync(path.join(drizzleDir, 'meta/_journal.json'), 'utf8')
    ) as {
      version: string;
      dialect: string;
      entries: Array<{ idx: number; version: string; when: number; tag: string; breakpoints: boolean }>;
    };
    fs.writeFileSync(
      path.join(tmpDir, 'meta/_journal.json'),
      JSON.stringify({ ...journalRaw, entries: journalRaw.entries.filter((e) => e.idx <= 10) }, null, 2)
    );
    for (const metaFile of fs.readdirSync(path.join(drizzleDir, 'meta'))) {
      if (/^00(0[0-9]|10)_snapshot\.json$/.test(metaFile)) {
        fs.copyFileSync(path.join(drizzleDir, 'meta', metaFile), path.join(tmpDir, 'meta', metaFile));
      }
    }

    const legacyDb = drizzlePglite(pg);
    await migratePglite(legacyDb, { migrationsFolder: tmpDir });

    await pg.query(
      `INSERT INTO users (id, role, name, email, initials)
       VALUES
         ('mig11-adm', 'admin', 'Admin Legacy', 'mig11-adm@example.test', 'AL'),
         ('mig11-stu', 'mahasiswa', 'Student Legacy', 'mig11-stu@example.test', 'SL')`
    );

    // Populate 4 representative pre-0011 guest threads
    await pg.query(
      `INSERT INTO guest_support_threads (id, ref, token_hash, nim_hash, ip_hash, student_id, status, created_at, updated_at)
       VALUES
         ('t-open-new', 'REF-OPEN-NEW', 'tok1', 'nim1', 'ip1', 'mig11-stu', 'open', NOW() - INTERVAL '3 hours', NOW() - INTERVAL '3 hours'),
         ('t-open-replied', 'REF-OPEN-REP', 'tok2', 'nim2', 'ip2', 'mig11-stu', 'open', NOW() - INTERVAL '5 hours', NOW() - INTERVAL '2 hours'),
         ('t-held', 'REF-HELD', 'tok3', 'nim3', 'ip3', 'mig11-stu', 'held', NOW() - INTERVAL '4 hours', NOW() - INTERVAL '4 hours'),
         ('t-resolved', 'REF-RESOLVED', 'tok4', 'nim4', 'ip4', 'mig11-stu', 'resolved', NOW() - INTERVAL '10 hours', NOW() - INTERVAL '1 hour')`
    );
    await pg.query(
      `INSERT INTO guest_support_messages (id, thread_id, sender_id, sender_name, sender_role, body, created_at_label, created_at, updated_at)
       VALUES
         ('m-1', 't-open-new', NULL, 'Guest', 'guest', 'Halo butuh bantuan', 'Today, 08:00', NOW() - INTERVAL '3 hours', NOW() - INTERVAL '3 hours'),
         ('m-2', 't-open-replied', NULL, 'Guest', 'guest', 'Lupa password', 'Today, 07:00', NOW() - INTERVAL '5 hours', NOW() - INTERVAL '5 hours'),
         ('m-3', 't-open-replied', 'mig11-adm', 'Admin Legacy', 'admin', 'Sudah kami cek', 'Today, 09:00', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '2 hours')`
    );

    // Run 0011 migration SQL
    const sql0011 = fs.readFileSync(path.join(drizzleDir, mig0011), 'utf8');
    const statements = sql0011
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await pg.query(stmt);
    }

    const rows = await pg.query<{
      id: string;
      pipeline_status: string;
      source: string;
      linked_user_id: string | null;
      sla_due_at: Date | null;
      first_response_at: Date | null;
      resolved_at: Date | null;
    }>(`SELECT id, pipeline_status, source, linked_user_id, sla_due_at, first_response_at, resolved_at FROM guest_support_threads ORDER BY id`);

    const byId = new Map(rows.rows.map((r) => [r.id, r]));
    assert.equal(byId.get('t-open-new')?.pipeline_status, 'baru');
    assert.equal(byId.get('t-open-replied')?.pipeline_status, 'menunggu_pengguna');
    assert.ok(byId.get('t-open-replied')?.first_response_at);
    assert.equal(byId.get('t-held')?.pipeline_status, 'ditangani');
    assert.equal(byId.get('t-resolved')?.pipeline_status, 'selesai');
    assert.ok(byId.get('t-resolved')?.resolved_at);
    for (const r of rows.rows) {
      assert.equal(r.source, 'guest');
      assert.equal(r.linked_user_id, 'mig11-stu');
      assert.ok(r.sla_due_at);
    }

    // Mutate one row manually, then re-run 0011 statements to prove idempotency
    await pg.query(`UPDATE guest_support_threads SET pipeline_status = 'ditangani' WHERE id = 't-open-new'`);
    for (const stmt of statements) {
      await pg.query(stmt);
    }
    const afterReRun = await pg.query<{ pipeline_status: string }>(
      `SELECT pipeline_status FROM guest_support_threads WHERE id = 't-open-new'`
    );
    assert.equal(afterReRun.rows[0]?.pipeline_status, 'ditangani', 'Re-running 0011 must preserve updated pipeline_status');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await pg.close();
  }
});

test('P3.2 ticket pipeline, SLA, internal notes isolation, link-user, and in-app support reports', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'p3-ticket-support-key';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p3-ticket-ai-key';
  delete process.env.IMPERSONATION_ENABLED;
  delete process.env.DATABASE_URL;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    impersonation,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../impersonation.ts'),
  ]);

  await runMigrations();
  const db = getDb();

  const admin = await createTestAdminSession('tkt-adm-1', 'tkt-adm-1@example.test', 'Ticket Admin');
  const admin2 = await createTestAdminSession('tkt-adm-2', 'tkt-adm-2@example.test', 'Ticket Admin Two');
  const lec = await createTestUserWithSession({
    id: 'tkt-lec-1',
    role: 'dosen',
    name: 'Dr. Dosen Pelapor',
    email: 'tkt-lec-1@example.test',
  });
  const stuA = await createTestUserWithSession({
    id: 'tkt-stu-a',
    role: 'mahasiswa',
    name: 'Mahasiswa Alpha',
    email: 'tkt-stu-a@example.test',
    nim: '44000001',
    mustChangePassword: false,
  });
  const stuB = await createTestUserWithSession({
    id: 'tkt-stu-b',
    role: 'mahasiswa',
    name: 'Mahasiswa Beta',
    email: 'tkt-stu-b@example.test',
    nim: '44000002',
    mustChangePassword: false,
  });

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const call = (token: string | null, method: string, urlPath: string, body?: unknown) =>
    fetch(`${base}${urlPath}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // 1. Guest start + poll baseline
    const guestStartRes = await call(null, 'POST', '/api/support/guest/start', {
      nim: '44000001',
      verificationToken: (await import('../support/crypto.ts')).createGuestVerificationToken({
        studentId: 'tkt-stu-a',
        nimHash: (await import('../support/crypto.ts')).hashNim('44000001'),
      }),
      message: 'Saya tidak bisa login ke akun saya',
    });
    assert.equal(guestStartRes.status, 200);
    const guestSession = (await guestStartRes.json()) as { ref: string; token: string };

    // 2. Auth checks on admin ticket routes
    for (const [method, urlPath, payload] of [
      ['GET', '/api/admin/tickets', undefined],
      ['GET', `/api/admin/tickets/${guestSession.ref}`, undefined],
      ['PATCH', `/api/admin/tickets/${guestSession.ref}`, { pipelineStatus: 'ditangani' }],
      ['POST', `/api/admin/tickets/${guestSession.ref}/notes`, { body: 'Internal check' }],
      ['POST', `/api/admin/tickets/${guestSession.ref}/link-user`, { nim: '44000001' }],
    ] as const) {
      assert.equal((await call(null, method, urlPath, payload)).status, 401);
      assert.equal((await call(lec.token, method, urlPath, payload)).status, 403);
      assert.equal((await call(stuA.token, method, urlPath, payload)).status, 403);
    }

    // Impersonating admin cannot hit admin ticket routes
    await impersonation.startImpersonation({
      sessionId: admin.sessionId,
      adminId: admin.id,
      targetUserId: lec.id,
      mode: 'view',
      reason: 'Checking ticket route isolation',
    });
    assert.equal((await call(admin.token, 'GET', '/api/admin/tickets')).status, 403);
    await impersonation.stopImpersonation(admin.sessionId);

    // 3. Auth checks on in-app report routes
    assert.equal(
      (await call(null, 'POST', '/api/support/report', {
        category: 'masalah_teknis',
        subject: 'Anon',
        message: 'Test',
      })).status,
      401
    );
    assert.equal(
      (await call(admin.token, 'POST', '/api/support/report', {
        category: 'masalah_teknis',
        subject: 'Admin blocked',
        message: 'Test',
      })).status,
      403
    );
    assert.equal((await call(admin.token, 'GET', '/api/support/my-tickets')).status, 403);

    // 4. Lecturer creates in-app roster request report
    assert.equal(
      (await call(lec.token, 'POST', '/api/support/report', {
        category: 'invalid_category',
        subject: 'Bad',
        message: 'Body',
      })).status,
      400
    );
    const reportRes = await call(lec.token, 'POST', '/api/support/report', {
      category: 'permintaan_roster',
      subject: 'Tambah mahasiswa pindahan ke DE-101',
      message: 'Mohon daftarkan mahasiswa NIM 44000099 ke kelas DE-101.',
    });
    assert.equal(reportRes.status, 201);
    const reportBody = (await reportRes.json()) as {
      ticket: {
        ref: string;
        source: string;
        category: string;
        subject: string;
        pipelineStatus: string;
        internalNotes?: unknown;
        assigneeId?: unknown;
        slaDueAt?: unknown;
        slaState?: unknown;
      };
    };
    const inAppRef = reportBody.ticket.ref;
    assert.equal(reportBody.ticket.source, 'in_app');
    assert.equal(reportBody.ticket.pipelineStatus, 'baru');
    assert.equal(reportBody.ticket.internalNotes, undefined);
    assert.equal(reportBody.ticket.assigneeId, undefined);
    assert.equal(reportBody.ticket.slaDueAt, undefined);
    assert.equal(reportBody.ticket.slaState, undefined);

    // 5. Admin inspects tickets list and detail
    const listRes = await call(admin.token, 'GET', `/api/admin/tickets?source=in_app&status=baru`);
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as {
      tickets: Array<{ ref: string; slaState: string; linkedUser: { id: string } | null }>;
      total: number;
    };
    assert.equal(listData.total, 1);
    assert.equal(listData.tickets[0].ref, inAppRef);
    assert.equal(listData.tickets[0].slaState, 'ok');
    assert.equal(listData.tickets[0].linkedUser?.id, lec.id);

    // 6. Pipeline validation & transitions + SLA states
    assert.equal(
      (await call(admin.token, 'PATCH', `/api/admin/tickets/${inAppRef}`, { pipelineStatus: 'bogus' })).status,
      400
    );
    assert.equal(
      (await call(admin.token, 'PATCH', `/api/admin/tickets/${inAppRef}`, { assigneeId: stuA.id })).status,
      400,
      'Non-admin cannot be assigned'
    );

    const assignRes = await call(admin.token, 'PATCH', `/api/admin/tickets/${inAppRef}`, {
      pipelineStatus: 'ditangani',
      assigneeId: admin2.id,
      priority: 'high',
    });
    assert.equal(assignRes.status, 200);
    const assignData = (await assignRes.json()) as {
      ticket: { pipelineStatus: string; assigneeId: string; priority: string };
    };
    assert.equal(assignData.ticket.pipelineStatus, 'ditangani');
    assert.equal(assignData.ticket.assigneeId, admin2.id);
    assert.equal(assignData.ticket.priority, 'high');

    // 7. Internal notes (with secret redaction) — strictly hidden from guest AND reporter
    assert.equal(
      (await call(admin.token, 'POST', `/api/admin/tickets/${inAppRef}/notes`, {
        body: 'x'.repeat(4001),
      })).status,
      400
    );
    const noteInApp = await call(admin.token, 'POST', `/api/admin/tickets/${inAppRef}/notes`, {
      body: 'INTERNAL_ONLY_NOTE password: SuperSecretNote123',
    });
    assert.equal(noteInApp.status, 201);
    const noteInAppData = (await noteInApp.json()) as { note: { body: string } };
    assert.doesNotMatch(noteInAppData.note.body, /SuperSecretNote123/);

    const noteGuest = await call(admin.token, 'POST', `/api/admin/tickets/${guestSession.ref}/notes`, {
      body: 'GUEST_INTERNAL_SECRET_NOTE',
    });
    assert.equal(noteGuest.status, 201);

    // Admin sees internal notes
    const adminDetail = await (await call(admin.token, 'GET', `/api/admin/tickets/${inAppRef}`)).json() as {
      ticket: { internalNotes: Array<{ body: string }> };
    };
    assert.equal(adminDetail.ticket.internalNotes.length, 1);
    assert.match(adminDetail.ticket.internalNotes[0].body, /INTERNAL_ONLY_NOTE/);

    // 8. Admin replies via inbox/reply AND ticket reply -> sets first_response_at & 'menunggu_pengguna'
    const adminReplyInApp = await call(admin.token, 'POST', `/api/admin/tickets/${inAppRef}/reply`, {
      body: 'Halo Pak/Bu Dosen, mahasiswa sedang kami proses.',
    });
    assert.equal(adminReplyInApp.status, 200);
    const replyData = (await adminReplyInApp.json()) as {
      ticket: { pipelineStatus: string; firstResponseAt: string | null };
    };
    assert.equal(replyData.ticket.pipelineStatus, 'menunggu_pengguna');
    assert.ok(replyData.ticket.firstResponseAt);

    // Reporter reads own ticket (no notes, no assignee, no SLA)
    const myList = await (await call(lec.token, 'GET', '/api/support/my-tickets')).json() as {
      tickets: Array<Record<string, unknown>>;
    };
    assert.equal(myList.tickets.length, 1);
    assert.equal('internalNotes' in myList.tickets[0], false);
    assert.equal('assigneeId' in myList.tickets[0], false);
    assert.equal('slaDueAt' in myList.tickets[0], false);
    assert.equal('slaState' in myList.tickets[0], false);

    const myDetailRes = await call(lec.token, 'GET', `/api/support/my-tickets/${inAppRef}`);
    assert.equal(myDetailRes.status, 200);
    const myDetailRaw = await myDetailRes.text();
    assert.doesNotMatch(myDetailRaw, /INTERNAL_ONLY_NOTE|tkt-adm-2|slaDueAt|slaState|assigneeId/);
    const myDetail = JSON.parse(myDetailRaw) as {
      ticket: { messages: Array<{ body: string; sender: string }> };
    };
    assert.equal(myDetail.ticket.messages.length, 2);
    assert.equal(myDetail.ticket.messages[1].sender, 'support');

    // Other users CANNOT read or reply to lecturer's ticket
    assert.equal((await call(stuA.token, 'GET', `/api/support/my-tickets/${inAppRef}`)).status, 403);
    assert.equal(
      (await call(stuA.token, 'POST', `/api/support/my-tickets/${inAppRef}/messages`, { body: 'Intip' })).status,
      403
    );

    // Reporter replies -> ticket returns to 'ditangani'
    const lecReply = await call(lec.token, 'POST', `/api/support/my-tickets/${inAppRef}/messages`, {
      body: 'Terima kasih, ditunggu kabarnya.',
    });
    assert.equal(lecReply.status, 200);
    const afterLecReply = await (await call(admin.token, 'GET', `/api/admin/tickets/${inAppRef}`)).json() as {
      ticket: { pipelineStatus: string };
    };
    assert.equal(afterLecReply.ticket.pipelineStatus, 'ditangani');

    // Admin resolves ticket -> 'selesai'
    const resolveRes = await call(admin.token, 'PATCH', `/api/admin/tickets/${inAppRef}`, {
      pipelineStatus: 'selesai',
    });
    assert.equal(resolveRes.status, 200);
    const resolvedBody = (await resolveRes.json()) as {
      ticket: { pipelineStatus: string; status: string; resolvedAt: string | null };
    };
    assert.equal(resolvedBody.ticket.pipelineStatus, 'selesai');
    assert.equal(resolvedBody.ticket.status, 'resolved');
    assert.ok(resolvedBody.ticket.resolvedAt);

    // 9. Existing guest inbox reply sets pipeline fields & guest poll NEVER exposes notes/SLA/assignee
    const guestReplyAdmin = await call(
      admin.token,
      'POST',
      `/api/support/inbox/${encodeURIComponent(guestSession.ref)}/reply`,
      { body: 'Silakan cek email pemulihan Anda.' }
    );
    assert.equal(guestReplyAdmin.status, 200);

    const pollRes = await fetch(
      `${base}/api/support/guest/poll?ref=${encodeURIComponent(guestSession.ref)}`,
      { headers: { 'X-Support-Token': guestSession.token } }
    );
    assert.equal(pollRes.status, 200);
    const pollRaw = await pollRes.text();
    assert.doesNotMatch(pollRaw, /GUEST_INTERNAL_SECRET_NOTE|slaDueAt|slaState|assigneeId|pipelineStatus/);
    const pollJson = JSON.parse(pollRaw) as { status: string; messages: Array<{ body: string }> };
    assert.equal(pollJson.status, 'open');
    assert.equal(pollJson.messages.length, 1);

    // Guest replies -> back to 'ditangani'
    const guestMsg2 = await call(null, 'POST', '/api/support/guest/message', {
      ...guestSession,
      message: 'Sudah dicek, belum masuk.',
    });
    assert.equal(guestMsg2.status, 200);
    const guestTicketAfter = await (await call(admin.token, 'GET', `/api/admin/tickets/${guestSession.ref}`)).json() as {
      ticket: { pipelineStatus: string; firstResponseAt: string | null };
    };
    assert.equal(guestTicketAfter.ticket.pipelineStatus, 'ditangani');
    assert.ok(guestTicketAfter.ticket.firstResponseAt);

    // 10. Link-user: unlink, 404 none, 409 ambiguous, 200 by NIM & by email
    const unlinkRes = await call(admin.token, 'POST', `/api/admin/tickets/${guestSession.ref}/link-user`, {
      unlink: true,
    });
    assert.equal(unlinkRes.status, 200);
    assert.equal(
      ((await unlinkRes.json()) as { ticket: { linkedUserId: string | null } }).ticket.linkedUserId,
      null
    );

    assert.equal(
      (await call(admin.token, 'POST', `/api/admin/tickets/${guestSession.ref}/link-user`, {
        nim: '99999999',
      })).status,
      404
    );

    assert.equal(
      (await call(admin.token, 'POST', `/api/admin/tickets/${guestSession.ref}/link-user`, {
        nim: '44000001',
        email: 'tkt-stu-b@example.test',
      })).status,
      409
    );

    const linkByEmail = await call(admin.token, 'POST', `/api/admin/tickets/${guestSession.ref}/link-user`, {
      email: 'tkt-stu-b@example.test',
    });
    assert.equal(linkByEmail.status, 200);
    assert.equal(
      ((await linkByEmail.json()) as { ticket: { linkedUserId: string } }).ticket.linkedUserId,
      stuB.id
    );

    const linkByNim = await call(admin.token, 'POST', `/api/admin/tickets/${guestSession.ref}/link-user`, {
      nim: '44000001',
    });
    assert.equal(linkByNim.status, 200);
    assert.equal(
      ((await linkByNim.json()) as { ticket: { linkedUserId: string } }).ticket.linkedUserId,
      stuA.id
    );

    // 11. SLA warning & breached verification
    const created20hAgo = new Date(Date.now() - 20 * 60 * 60 * 1000);
    const dueIn4h = new Date(Date.now() + 4 * 60 * 60 * 1000);
    await db.insert(schema.guestSupportThreads).values({
      id: 'sla-warn-tkt',
      ref: 'SLA-WARN-1',
      source: 'in_app',
      status: 'open',
      pipelineStatus: 'baru',
      linkedUserId: stuA.id,
      subject: 'Warning SLA',
      slaDueAt: dueIn4h,
      createdAt: created20hAgo,
      updatedAt: created20hAgo,
    });
    const warnDetail = await (await call(admin.token, 'GET', '/api/admin/tickets/SLA-WARN-1')).json() as {
      ticket: { slaState: string };
    };
    assert.equal(warnDetail.ticket.slaState, 'warning');

    await db
      .update(schema.guestSupportThreads)
      .set({ slaDueAt: new Date(Date.now() - 60 * 60 * 1000) })
      .where(eq(schema.guestSupportThreads.ref, 'SLA-WARN-1'));
    const breachDetail = await (await call(admin.token, 'GET', '/api/admin/tickets/SLA-WARN-1')).json() as {
      ticket: { slaState: string };
    };
    assert.equal(breachDetail.ticket.slaState, 'breached');

    // 12. Rate limit on POST /api/support/report (5 per 15 min per user)
    for (let i = 0; i < 4; i++) {
      const r = await call(lec.token, 'POST', '/api/support/report', {
        category: 'lainnya',
        subject: `Laporan ke-${i + 2}`,
        message: 'Pesan laporan berkala.',
      });
      assert.equal(r.status, 201);
    }
    const rateLimited = await call(lec.token, 'POST', '/api/support/report', {
      category: 'lainnya',
      subject: 'Laporan ke-6',
      message: 'Harus kena limit.',
    });
    assert.equal(rateLimited.status, 429);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
