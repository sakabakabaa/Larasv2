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
    await db.insert(schema.users).values({ id: 'builder-lecturer', role: 'dosen', name: 'Builder', email: 'builder@example.test', initials: 'B' });
    await db.insert(schema.courses).values({ id: 'builder-course', lecturerId: 'builder-lecturer', code: 'B-1', title: 'Builder', instructor: 'Builder', semester: 'Test', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
    await db.insert(schema.liveSessions).values({ id: 'builder-session', courseId: 'builder-course', title: 'Draft', scheduledDate: '2026-11-26', startTime: '10:00', joinWindowLabel: '10:00', elements: [{ id: 'a', title: 'Now', instruction: 'Base' }], versions: [] });
    const session = await createSession('builder-lecturer');
    server = app.listen(0);
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const headers = { 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' };
    const initial = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, 'builder-session'));
    const stale = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/elements`, { method: 'PATCH', headers, body: JSON.stringify({ baseRevision: 0, baseElements: [{ id: 'a', title: 'Base', instruction: 'Base' }], elements: [{ id: 'a', title: 'Base', instruction: 'Client' }] }) });
    assert.equal(stale.status, 409);
    const conflict = await stale.json() as { serverVersion: { elements: unknown[] }; clientVersion: { elements: unknown[] }; merged: unknown[] | null; conflicts: unknown[] };
    assert.deepEqual(conflict.serverVersion.elements, initial[0].elements);
    assert.equal(conflict.clientVersion.elements[0] && conflict.merged?.length, 1);
    assert.deepEqual(conflict.conflicts, []);
    const invalid = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/elements`, { method: 'PATCH', headers, body: JSON.stringify({ elements: [{ id: 'a', instructionId: 5 }] }) });
    assert.equal(invalid.status, 400);

    await db.update(schema.liveSessions).set({ versions: [{ id: 'old-version', label: 'Earlier', savedAt: 'Today', elements: [{ id: 'a', instruction: 'Earlier' }] }] }).where(eq(schema.liveSessions.id, 'builder-session'));
    const missingVersion = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/restore-version`, { method: 'POST', headers, body: JSON.stringify({ versionId: 'missing' }) });
    assert.equal(missingVersion.status, 404);
    const restored = await fetch(`http://127.0.0.1:${addr.port}/api/live-sessions/builder-session/restore-version`, { method: 'POST', headers, body: JSON.stringify({ versionId: 'old-version' }) });
    assert.equal(restored.status, 200);
    const afterRestore = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, 'builder-session'));
    assert.deepEqual(afterRestore[0].elements, [{ id: 'a', instruction: 'Earlier' }]);
    assert.equal((afterRestore[0].versions as Array<{ id: string }>).length, 2);
    assert.equal((afterRestore[0].versions as Array<{ id: string }>)[1].id, 'old-version');
  } finally {
    if (server) await new Promise<void>((resolve, reject) => server!.close((err) => err ? reject(err) : resolve()));
    await dbClient.closeDatabase();
  }
});
