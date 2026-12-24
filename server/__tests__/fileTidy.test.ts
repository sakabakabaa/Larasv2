import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

/** The smallest zip that holds word/document.xml. */
function docx(text: string): Buffer {
  const name = Buffer.from('word/document.xml');
  const data = zlib.deflateRawSync(Buffer.from(`<w:document><w:p><w:t>${text}</w:t></w:p></w:document>`));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

test('tidy: plan, stale plan, apply, new uploads, undo, and only for the course owner', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  const [{ app }, { closeDatabase, getDb, runMigrations }, s, { createSession }, { readDocxHeading }, { eq }] = await Promise.all([
    import('../../server.ts'), import('../db/client.ts'), import('../db/schema.ts'), import('../repositories/sessionsRepo.ts'), import('../docxHeading.ts'), import('drizzle-orm'),
  ]);
  assert.equal(readDocxHeading(Buffer.from('not a zip')), null);
  await runMigrations();
  const db = getDb();
  const user = (id: string, role: 'dosen' | 'mahasiswa') => ({ id, role, name: id, email: `${id}@example.test`, initials: 'X', passwordHash: 'hash', emailVerified: true, ...(role === 'mahasiswa' ? { nim: id } : {}) });
  await db.insert(s.users).values([user('td-lec', 'dosen'), user('td-other', 'dosen'), user('td-stu', 'mahasiswa')]);
  await db.insert(s.courses).values({ id: 'td-c', lecturerId: 'td-lec', code: 'TD', title: 'TD', instructor: 'L', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
  await db.insert(s.enrollments).values({ id: 'td-e', courseId: 'td-c', studentId: 'td-stu', status: 'active' });
  const token: Record<string, string> = {};
  for (const id of ['td-lec', 'td-other', 'td-stu']) token[id] = (await createSession(id)).token;

  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const call = async (as: string, method: string, path: string, body?: unknown) => {
      const res = await fetch(`http://127.0.0.1:${address.port}/api/courses/td-c/files${path}`, {
        method,
        headers: { Authorization: `Bearer ${token[as]}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: (await res.json()) as any };
    };
    const upload = (name: string, bytes: Buffer, extra = {}) =>
      call('td-lec', 'POST', '', { name, kind: 'doc', contentBase64: bytes.toString('base64'), ...extra });
    const row = async (id: string) => (await db.select().from(s.courseFiles).where(eq(s.courseFiles.id, id)))[0];

    const tabu = (await upload('tabu_tabu.docx', docx('Tabu-Karten — Kapitel 2, Seite 18–20'))).body.file.id;
    const hero = (await upload('hero_k11.png', Buffer.from('png'), { visibility: 'activities_only' })).body.file.id;
    const odd = (await upload('RPS.pdf', Buffer.from('rps'))).body.file.id;
    const copy = (await upload('RPS copy.pdf', Buffer.from('rps'))).body.file.id;
    assert.equal((await row(hero)).folderId, null);

    for (const who of ['td-other', 'td-stu']) {
      assert.equal((await call(who, 'GET', '/tidy')).status, 403, who);
      assert.equal((await call(who, 'POST', '/tidy', { token: 'x' })).status, 403, who);
      assert.equal((await call(who, 'POST', '/tidy/undo', { undoId: 'x' })).status, 403, who);
    }

    const plan = await call('td-lec', 'GET', '/tidy');
    assert.equal(plan.status, 200);
    assert.equal(plan.body.undo, null);
    assert.deepEqual(plan.body.duplicates.map((d: any) => d.fileId), [copy]);
    assert.equal(plan.body.moves.find((m: any) => m.fileId === tabu).name, 'Tabu K2 S18-20.docx');
    assert.equal((await row(tabu)).folderId, null); // looking changes nothing

    // A file changed after the plan was opened: refused as a whole.
    await db.update(s.courseFiles).set({ name: 'RPS 2026.pdf' }).where(eq(s.courseFiles.id, odd));
    assert.equal((await call('td-lec', 'POST', '/tidy', { token: plan.body.token })).status, 409);
    assert.equal((await row(tabu)).folderId, null);

    const fresh = await call('td-lec', 'GET', '/tidy');
    const done = await call('td-lec', 'POST', '/tidy', { token: fresh.body.token });
    assert.equal(done.status, 200);
    assert.equal(done.body.moved + done.body.trashed, 4);
    assert.equal((await row(hero)).visibility, 'activities_only');
    const trashedId = fresh.body.duplicates[0].fileId;
    assert.equal((await row(trashedId)).trashed, true);

    // A new upload in the root joins the folders; switched off or inside a folder it stays put.
    const foldersBefore = (await db.select().from(s.courseFolders)).length;
    const placed = await upload('tabu_tabu.docx', docx('Tabu-Karten — Kapitel 2, Seite 18–20 neu'), { autoFolder: true });
    assert.equal(placed.body.file.folderId, (await row(tabu)).folderId);
    assert.equal(placed.body.file.name, 'Tabu K2 S18-20 (2).docx');
    assert.equal((await db.select().from(s.courseFolders)).length, foldersBefore);
    assert.equal((await upload('notes.txt', Buffer.from('n'), { autoFolder: true })).body.file.folderId, null);

    // Undo: a file renamed since then stays, and so does its folder.
    await db.update(s.courseFiles).set({ name: 'Mein Bild.png' }).where(eq(s.courseFiles.id, hero));
    const again = await call('td-lec', 'GET', '/tidy');
    const undone = await call('td-lec', 'POST', '/tidy/undo', { undoId: again.body.undo.id });
    assert.deepEqual(undone.body, { restored: 3, kept: 1, keptNames: ['hero_k11.png'] });
    assert.equal((await row(tabu)).name, 'tabu_tabu.docx');
    assert.equal((await row(tabu)).folderId, null);
    assert.equal((await row(trashedId)).trashed, false);
    assert.ok((await row(hero)).folderId);
    const left = (await db.select().from(s.courseFolders)).map((f) => f.name);
    assert.ok(!left.includes('Perlu dicek'));
    assert.ok(left.includes('Gambar') && left.includes('Permainan')); // hero, and the later upload
    assert.equal((await call('td-lec', 'POST', '/tidy/undo', { undoId: again.body.undo.id })).status, 409);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
  }
});
