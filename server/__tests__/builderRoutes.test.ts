import test from 'node:test';
import assert from 'node:assert/strict';

test('builder draft conflicts return versions and shared merge output through Express', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  const [{ app }, dbClient, schema, { createSession }, { eq }] = await Promise.all([
    import('../../server.ts'), import('../db/client.ts'), import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'), import('drizzle-orm'),
  ]);
  let server: ReturnType<typeof app.listen> | undefined;
  try {
    await dbClient.runMigrations();
    const db = dbClient.getDb();
    await db.insert(schema.users).values([
      { id: 'builder-lecturer', role: 'dosen', name: 'Builder', email: 'builder@example.test', initials: 'B' },
      { id: 'builder-other', role: 'dosen', name: 'Other', email: 'other-builder@example.test', initials: 'O' },
      { id: 'builder-student', role: 'mahasiswa', name: 'Student', email: 'student-builder@example.test', initials: 'S' },
    ]);
    await db.insert(schema.courses).values({ id: 'builder-course', lecturerId: 'builder-lecturer', code: 'B-1', title: 'Builder', instructor: 'Builder', semester: 'Test', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
    await db.insert(schema.liveSessions).values({ id: 'builder-session', courseId: 'builder-course', title: 'Draft', scheduledDate: '2026-11-26', startTime: '10:00', joinWindowLabel: '10:00', elements: [{ id: 'a', title: 'Now', instruction: 'Base' }], versions: [] });
    const session = await createSession('builder-lecturer');
    const otherSession = await createSession('builder-other');
    const studentSession = await createSession('builder-student');
    server = app.listen(0);
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const headers = { 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' };
    const otherHeaders = { 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${otherSession.token}`, 'Content-Type': 'application/json' };
    const studentHeaders = { 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${studentSession.token}`, 'Content-Type': 'application/json' };
    const workspaceRes = await fetch(`http://127.0.0.1:${addr.port}/api/workspace`, { headers });
    assert.equal(workspaceRes.status, 200);
    const workspaceData = await workspaceRes.json() as { liveSessions: Array<{ id: string; revision?: number }> };
    const wsSession = workspaceData.liveSessions.find((s) => s.id === 'builder-session');
    assert.equal(typeof wsSession?.revision, 'number');

    const initial = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, 'builder-session'));
    const stale = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/elements`, { method: 'PATCH', headers, body: JSON.stringify({ baseRevision: 0, baseElements: [{ id: 'a', title: 'Base', instruction: 'Base' }], elements: [{ id: 'a', title: 'Base', instruction: 'Client' }] }) });
    assert.equal(stale.status, 409);
    const conflict = await stale.json() as { serverVersion: { revision: number; elements: unknown[] }; clientVersion: { elements: unknown[] }; merged: unknown[] | null; conflicts: unknown[] };
    assert.deepEqual(conflict.serverVersion.elements, initial[0].elements);
    assert.equal(conflict.serverVersion.revision, wsSession?.revision);
    assert.equal(conflict.clientVersion.elements[0] && conflict.merged?.length, 1);
    assert.deepEqual(conflict.conflicts, []);
    const invalid = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/elements`, { method: 'PATCH', headers, body: JSON.stringify({ elements: [{ id: 'a', instructionId: 5 }] }) });
    assert.equal(invalid.status, 400);

    const savedOk = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/elements`, { method: 'PATCH', headers, body: JSON.stringify({ baseRevision: wsSession!.revision, baseElements: initial[0].elements, elements: conflict.merged }) });
    assert.equal(savedOk.status, 200);
    const savedPayload = await savedOk.json() as { revision?: number };
    assert.equal(typeof savedPayload.revision, 'number');

    await db.update(schema.liveSessions).set({ versions: [{ id: 'old-version', label: 'Earlier', savedAt: 'Today', elements: [{ id: 'a', instruction: 'Earlier' }] }] }).where(eq(schema.liveSessions.id, 'builder-session'));
    const missingSession = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/unknown-session/restore-version`, { method: 'POST', headers, body: JSON.stringify({ versionId: 'old-version' }) });
    assert.equal(missingSession.status, 404);
    const missingVersion = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/restore-version`, { method: 'POST', headers, body: JSON.stringify({ versionId: 'missing' }) });
    assert.equal(missingVersion.status, 404);
    const otherDenied = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/restore-version`, { method: 'POST', headers: otherHeaders, body: JSON.stringify({ versionId: 'old-version' }) });
    assert.equal(otherDenied.status, 403);
    const studentDenied = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/versions/old-version/restore`, { method: 'POST', headers: studentHeaders });
    assert.equal(studentDenied.status, 403);

    const listVersions = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/versions`, { headers });
    assert.equal(listVersions.status, 200);
    const listed = await listVersions.json() as { versions: Array<{ id: string }> };
    assert.equal(listed.versions.length, 1);

    const restored = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/restore-version`, { method: 'POST', headers, body: JSON.stringify({ versionId: 'old-version' }) });
    assert.equal(restored.status, 200);
    const restoredPayload = await restored.json() as { versions: Array<{ id: string; label: string }> };
    assert.equal(restoredPayload.versions.length, 2);
    assert.ok(restoredPayload.versions[0].id !== 'old-version');
    assert.match(restoredPayload.versions[0].label, /Restored:/);

    const restoredViaParam = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/versions/old-version/restore`, { method: 'POST', headers });
    assert.equal(restoredViaParam.status, 200);
    const afterRestore = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, 'builder-session'));
    assert.deepEqual(afterRestore[0].elements, [{ id: 'a', instruction: 'Earlier' }]);
    assert.equal((afterRestore[0].versions as Array<{ id: string }>).length, 3);
    assert.equal((afterRestore[0].versions as Array<{ id: string }>)[2].id, 'old-version');

    const studentImport = await fetch(`http://127.0.0.1:${addr.port}/api/builder/import-document`, { method: 'POST', headers: studentHeaders, body: JSON.stringify({ text: '# Hello\nWorld' }) });
    assert.equal(studentImport.status, 403);

    const textImport = await fetch(`http://127.0.0.1:${addr.port}/api/builder/import-document`, { method: 'POST', headers, body: JSON.stringify({ text: '# Week 1\nRead carefully.' }) });
    assert.equal(textImport.status, 200);
    const textImported = await textImport.json() as { elements: Array<{ type: string; title: string }>; issues: { mustFix: unknown[]; warnings: unknown[] } };
    assert.equal(textImported.elements.length, 2);
    assert.equal(textImported.elements[0].type, 'text');
    assert.equal(textImported.elements[0].title, 'Week 1');
    assert.equal(textImported.elements[1].type, 'passage');
    assert.deepEqual(textImported.issues.mustFix, []);

    const b64Txt = Buffer.from('# Intro\nParagraph one.', 'utf8').toString('base64');
    const fileImport = await fetch(`http://127.0.0.1:${addr.port}/api/builder/import-document`, { method: 'POST', headers, body: JSON.stringify({ fileName: 'notes.txt', mimeType: 'text/plain', contentBase64: b64Txt }) });
    assert.equal(fileImport.status, 200);
    const fileImported = await fileImport.json() as { elements: Array<{ type: string }> };
    assert.equal(fileImported.elements.length, 2);

    const docxImport = await fetch(`http://127.0.0.1:${addr.port}/api/builder/import-document`, { method: 'POST', headers, body: JSON.stringify({ fileName: 'notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', contentBase64: b64Txt }) });
    assert.equal(docxImport.status, 415);

    const badTypeImport = await fetch(`http://127.0.0.1:${addr.port}/api/builder/import-document`, { method: 'POST', headers, body: JSON.stringify({ fileName: 'notes.pdf', mimeType: 'application/pdf', contentBase64: b64Txt }) });
    assert.equal(badTypeImport.status, 415);

    const badB64Import = await fetch(`http://127.0.0.1:${addr.port}/api/builder/import-document`, { method: 'POST', headers, body: JSON.stringify({ fileName: 'notes.txt', mimeType: 'text/plain', contentBase64: 'not*valid' }) });
    assert.equal(badB64Import.status, 400);

    const tooBigText = await fetch(`http://127.0.0.1:${addr.port}/api/builder/import-document`, { method: 'POST', headers, body: JSON.stringify({ text: 'a'.repeat(1024 * 1024 + 1) }) });
    assert.equal(tooBigText.status, 413);

    const tooBigB64 = await fetch(`http://127.0.0.1:${addr.port}/api/builder/import-document`, { method: 'POST', headers, body: JSON.stringify({ fileName: 'big.txt', mimeType: 'text/plain', contentBase64: Buffer.alloc(1024 * 1024 + 1, 65).toString('base64') }) });
    assert.equal(tooBigB64.status, 413);
  } finally {
    if (server) await new Promise<void>((resolve, reject) => server!.close((err) => err ? reject(err) : resolve()));
    await dbClient.closeDatabase();
  }
});
