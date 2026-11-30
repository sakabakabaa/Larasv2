import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { eq, like, sql } from 'drizzle-orm';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { assignments, attendanceRecords, attendanceSessions, courseFiles, courseSections, courses, enrollments, liveAttempts, liveSessions, submissions, users } from '../db/schema.ts';
import { buildPrivateFileStoragePath, type UploadedObjectMeta } from '../storageService.ts';
import { MAX_PAPER_BYTES } from '../paperExtract.ts';
import { DEFAULT_STAGES, parseStageList, runImport, type ImportOptions } from '../../scripts/import-v1/importer.ts';
import { renderReport, type ImportReport } from '../../scripts/import-v1/report.ts';
import type { BlobStore } from '../../scripts/import-v1/blobStore.ts';
import { FileSource } from '../../scripts/import-v1/filesSource.ts';
import { MAX_UPLOAD_BYTES, detectFileKind, isSafeSegment, mimeFor, sizeLabel, stripPocketBaseSuffix } from '../../scripts/import-v1/fileMeta.ts';
import { FILE_COLLECTIONS, addSyntheticFiles, buildSyntheticV1, type SyntheticFiles } from './helpers/v1Fixture.ts';

const ALL = ['1', '2', '4'] as const;
let dir = '';
let snapshot = '';
let snapshotNoColl = '';
let storage = '';
let storageNoColl = '';
let synth: SyntheticFiles;
let snapshotLive = '';
let storageLive = '';

before(async () => {
  await runMigrations();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-v1-files-test-'));
  snapshot = path.join(dir, 'synthetic.db');
  buildSyntheticV1(snapshot);
  storage = path.join(dir, 'storage');
  synth = addSyntheticFiles(snapshot, storage);
  snapshotNoColl = path.join(dir, 'synthetic-nocoll.db');
  buildSyntheticV1(snapshotNoColl);
  storageNoColl = path.join(dir, 'storage-nocoll');
  addSyntheticFiles(snapshotNoColl, storageNoColl, { withCollections: false });
  snapshotLive = path.join(dir, 'synthetic-live.db');
  buildSyntheticV1(snapshotLive, { liveContent: true });
  storageLive = path.join(dir, 'storage-live');
  addSyntheticFiles(snapshotLive, storageLive);
});

after(async () => {
  await closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
  if (synth) fs.rmSync(synth.outsideFile, { force: true });
});

async function reset(): Promise<void> {
  const db = getDb();
  await db.delete(attendanceRecords);
  await db.delete(attendanceSessions);
  await db.delete(courseFiles);
  await db.delete(submissions);
  await db.delete(assignments);
  await db.delete(enrollments);
  await db.delete(courseSections);
  await db.delete(courses);
  await db.delete(users);
}

/** In-memory object storage with call counters. No network. */
class MemoryStore implements BlobStore {
  objects = new Map<string, Buffer>();
  statCalls = 0;
  uploadCalls = 0;
  inFlight = 0;
  maxInFlight = 0;
  failFor: ((p: { fileName: string }) => boolean) | null = null;
  async stat(storagePath: string) {
    this.statCalls += 1;
    const o = this.objects.get(storagePath);
    return o ? { sizeBytes: o.byteLength } : null;
  }
  async upload(p: { courseId: string; fileId: string; fileName: string; buffer: Buffer; mimeType: string }): Promise<UploadedObjectMeta> {
    this.uploadCalls += 1;
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    await new Promise((r) => setTimeout(r, 5));
    this.inFlight -= 1;
    if (this.failFor?.(p)) throw new Error('boom: secret detail that must never be reported');
    const storagePath = buildPrivateFileStoragePath(p);
    this.objects.set(storagePath, Buffer.from(p.buffer));
    return { storagePath, sizeBytes: p.buffer.byteLength, mimeType: p.mimeType, checksumSha256: crypto.createHash('sha256').update(p.buffer).digest('hex') };
  }
}

const opts = (over: Partial<ImportOptions> = {}): ImportOptions => ({
  snapshotPath: snapshot,
  stages: parseStageList([...ALL]).stages,
  v1FilesDir: storage,
  ...over,
});
const tbl = (r: ImportReport, name: string) => {
  const found = r.tables.find((x) => x.v1Table === name);
  assert.ok(found, `table ${name} in report`);
  return found;
};
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const countLibrary = async () => (await getDb().select({ n: sql<number>`count(*)::int` }).from(courseFiles).where(like(courseFiles.id, 'v1-%')))[0].n;
const skipCounts = (t: { skipped: Record<string, { count: number }> }) => Object.fromEntries(Object.entries(t.skipped).map(([k, v]) => [k, v.count]));

test('stage 4 is opt-in: numbers and names parse, the default stays stages 1 and 2', () => {
  assert.deepEqual(parseStageList(['4']).stages, ['libraryfiles', 'submissionfiles']);
  assert.deepEqual(parseStageList(['1', '2', '3', '4']).unknown, []);
  assert.ok(!DEFAULT_STAGES.includes('libraryfiles' as never));
  assert.equal(MAX_UPLOAD_BYTES, MAX_PAPER_BYTES, 'same ceiling as v2 submission uploads');
});

test('stage 4 without --v1-files aborts before touching anything', async () => {
  await reset();
  await assert.rejects(() => runImport({ snapshotPath: snapshot, stages: parseStageList(['4']).stages }), /--v1-files/);
  await assert.rejects(() => runImport(opts({ v1FilesDir: path.join(dir, 'nope') })), /existing directory/);
});

test('dry run: verifies every source file, reports counts and bytes, uploads and writes nothing', async () => {
  await reset();
  const store = new MemoryStore();
  const report = await runImport(opts({ blobStore: store }));
  assert.equal(report.mode, 'dry-run');
  assert.equal(report.committed, false);
  assert.equal(report.ok, true, renderReport(report));
  assert.equal(store.statCalls + store.uploadCalls, 0, 'dry run must not touch storage');
  assert.equal(store.objects.size, 0);
  assert.equal(await countLibrary(), 0);
  assert.equal((await getDb().select().from(submissions).where(like(submissions.id, 'v1-%'))).length, 0);
  const b = report.blobs!;
  // fl1, flMulti x2 (two courses), flText + submissions sub1b/b_1, sub7
  assert.equal(b.sourcesChecked, 6);
  assert.equal(b.bytesChecked, [
    synth.content.get('fl1/panduan_abc.pdf')!, synth.content.get('flMulti/slides_1234567890.pptx')!, synth.content.get('flMulti/slides_1234567890.pptx')!,
    synth.content.get('flText/catatan_abcdefghij.txt')!, synth.content.get('sub1b/b_1.pdf')!, synth.content.get('sub7/esai_abcdefghij.txt')!,
  ].reduce((n, x) => n + x.byteLength, 0));
  assert.equal(b.uploaded, 0);
  assert.equal(b.orphanBlobs, 0);
  assert.match(renderReport(report), /dry run: nothing was read or uploaded/);
});

test('commit: library files and submission attachments land in storage and in the database like v2 uploads', async () => {
  await reset();
  const store = new MemoryStore();
  const report = await runImport(opts({ commit: true, blobStore: store, uploadConcurrency: 2 }));
  assert.equal(report.committed, true, renderReport(report));
  assert.equal(report.ok, true, renderReport(report));
  assert.ok(store.maxInFlight <= 2, 'concurrency limit respected');

  // library
  const lib = tbl(report, 'file_library');
  assert.equal(lib.inserted, 4);
  assert.deepEqual(skipCounts(lib), {
    file_missing: 1, // flMissing; flLink is a symlink
    path_unsafe: 3, // ../../x, a/b, a record id with ..
    symlink_rejected: 1,
    oversize: 1,
    unsupported_type: 1,
    empty_file: 1,
    no_course_linked: 1,
    course_not_imported: 1,
    file_name_missing: 1,
  });
  assert.equal(lib.failed.length, 0);
  const rows = new Map((await getDb().select().from(courseFiles).where(like(courseFiles.id, 'v1-%'))).map((r) => [r.id, r]));
  assert.deepEqual([...rows.keys()].sort(), ['v1-fl1', 'v1-flMulti', 'v1-flMulti-crs2', 'v1-flText']);
  const fl1 = rows.get('v1-fl1')!;
  const guide = synth.content.get('fl1/panduan_abc.pdf')!;
  assert.equal(fl1.courseId, 'v1-crs1');
  assert.equal(fl1.name, 'Panduan.pdf');
  assert.equal(fl1.kind, 'pdf');
  assert.equal(fl1.mimeType, 'application/pdf');
  assert.equal(fl1.sizeBytes, guide.byteLength);
  assert.equal(fl1.size, `${guide.byteLength} B`);
  assert.equal(fl1.checksumSha256, sha(guide));
  assert.equal(fl1.storagePath, 'courses/v1-crs1/v1-fl1/Panduan.pdf');
  assert.deepEqual(store.objects.get(fl1.storagePath!), guide);
  assert.equal(fl1.folderId, null);
  assert.equal(fl1.trashed, false);
  assert.equal(fl1.attachedToAI, false);
  assert.equal(fl1.extractedText, '');
  assert.equal((fl1.versions as unknown[]).length, 1);
  assert.match(fl1.uploadedAt, /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/);
  assert.equal(fl1.createdAt.toISOString(), '2026-02-12T08:00:00.000Z');
  // a title without extension gets the file's, the second course gets its own row and blob
  assert.equal(rows.get('v1-flMulti')!.name, 'Slides minggu satu.pptx');
  assert.equal(rows.get('v1-flMulti')!.kind, 'slides');
  assert.equal(rows.get('v1-flMulti-crs2')!.courseId, 'v1-crs2');
  assert.equal(rows.get('v1-flMulti-crs2')!.storagePath, 'courses/v1-crs2/v1-flMulti-crs2/Slides_minggu_satu.pptx');
  assert.ok(store.objects.has('courses/v1-crs2/v1-flMulti-crs2/Slides_minggu_satu.pptx'));
  // an archived v1 file arrives in the v2 trash, restorable
  const txt = rows.get('v1-flText')!;
  assert.equal(txt.trashed, true);
  assert.ok(txt.deletedAt);
  assert.ok(lib.notes.status_archived_imported_as_trashed);

  // submission attachments: the first file of the latest handed-in row only
  const sub = tbl(report, 'assignment_submissions (attachments)');
  assert.equal(sub.updated, 2);
  assert.deepEqual(skipCounts(sub), { file_missing: 1, path_unsafe: 1, submission_not_in_target: 1 });
  assert.equal(sub.notes.earlier_revision_attachment_not_imported.count, 1);
  assert.equal(sub.notes.extra_attachment_not_imported.count, 1);
  assert.equal(sub.notes.draft_attachment_not_imported.count, 1);
  const s1 = (await getDb().select().from(submissions).where(eq(submissions.id, 'v1-sub1')))[0];
  assert.equal(s1.attachmentName, 'b_1.pdf');
  assert.equal(s1.attachmentStoragePath, 'courses/v1-crs1/sub-v1-sub1/b_1.pdf');
  assert.deepEqual(store.objects.get(s1.attachmentStoragePath!), synth.content.get('sub1b/b_1.pdf'));
  const s7 = (await getDb().select().from(submissions).where(eq(submissions.id, 'v1-sub7')))[0];
  assert.equal(s7.attachmentStoragePath, 'courses/v1-crs1/sub-v1-sub7/esai_abcdefghij.txt');
  assert.equal(s7.attachmentText, 'Isi esai sintetis', 'text files get attachment_text like a v2 upload');
  const s3 = (await getDb().select().from(submissions).where(eq(submissions.id, 'v1-sub3')))[0];
  assert.equal(s3.attachmentStoragePath, null, 'a missing blob leaves the submission without a stored file');

  // nothing from outside the storage root was ever read into the bucket
  for (const buf of store.objects.values()) assert.notDeepEqual(buf, synth.outsideContent);
  assert.equal(store.objects.size, 6);
  assert.equal(report.blobs!.uploaded, 6);
  assert.equal(report.blobs!.orphanBlobs, 0);
  assert.ok(report.comparison.find((c) => c.label === 'course_files (library)')?.ok);
  assert.ok(report.comparison.find((c) => c.label === 'submission attachments')?.ok);
  assert.ok(report.unmappedFields.find((u) => u.table === 'file_library')?.fields.some((f) => f.field === 'description'));
});

test('re-run is idempotent: nothing is uploaded or written twice, and an existing blob of the same size is reused', async () => {
  const store = new MemoryStore();
  await reset();
  await runImport(opts({ commit: true, blobStore: store }));
  const objects = new Map(store.objects);
  const uploadsBefore = store.uploadCalls;

  // everything in the same run order: stage 4 alone, rows already there
  const again = await runImport(opts({ stages: parseStageList(['4']).stages, commit: true, blobStore: store }));
  assert.equal(again.ok, true, renderReport(again));
  assert.equal(again.committed, true);
  assert.equal(tbl(again, 'file_library').inserted, 0);
  assert.equal(tbl(again, 'file_library').unchanged, 4);
  assert.equal(tbl(again, 'assignment_submissions (attachments)').updated, 0);
  assert.equal(tbl(again, 'assignment_submissions (attachments)').unchanged, 2);
  assert.equal(store.uploadCalls, uploadsBefore);
  assert.equal(again.blobs!.uploaded, 0);

  // rows lost, blobs kept (e.g. an earlier rolled-back run): rows come back, no upload happens
  await getDb().delete(courseFiles);
  await getDb().update(submissions).set({ attachmentStoragePath: null, attachmentText: null });
  const heal = await runImport(opts({ stages: parseStageList(['4']).stages, commit: true, blobStore: store }));
  assert.equal(heal.ok, true, renderReport(heal));
  assert.equal(store.uploadCalls, uploadsBefore, 'same size in storage: not uploaded again');
  assert.equal(heal.blobs!.alreadyInStorage, 6);
  assert.equal(heal.blobs!.uploaded, 0);
  assert.equal(tbl(heal, 'file_library').inserted, 4);
  assert.deepEqual(store.objects, objects);
  const fl1 = (await getDb().select().from(courseFiles).where(eq(courseFiles.id, 'v1-fl1')))[0];
  assert.equal(fl1.checksumSha256, sha(synth.content.get('fl1/panduan_abc.pdf')!), 'checksum is computed even when the upload is skipped');
});

test('an object with a different size is replaced', async () => {
  await reset();
  const store = new MemoryStore();
  store.objects.set('courses/v1-crs1/v1-fl1/Panduan.pdf', Buffer.from('short'));
  const r = await runImport(opts({ commit: true, blobStore: store }));
  assert.equal(r.ok, true, renderReport(r));
  assert.deepEqual(store.objects.get('courses/v1-crs1/v1-fl1/Panduan.pdf'), synth.content.get('fl1/panduan_abc.pdf'));
});

test('a failed upload fails its row, rolls everything back by default, and the uploaded blobs are counted as orphans', async () => {
  await reset();
  const store = new MemoryStore();
  store.failFor = (p) => p.fileName === 'Panduan.pdf';
  const report = await runImport(opts({ commit: true, blobStore: store }));
  assert.equal(report.committed, false);
  assert.equal(report.ok, false);
  assert.equal(await countLibrary(), 0, 'no dangling rows');
  assert.equal((await getDb().select().from(users).where(like(users.id, 'v1-%'))).length, 0, 'earlier stages roll back too');
  assert.deepEqual(tbl(report, 'file_library').failed, [{ id: 'fl1', reason: 'upload_failed' }]);
  assert.equal(report.blobs!.uploadFailed, 1);
  assert.equal(report.blobs!.uploaded, 5);
  assert.equal(report.blobs!.orphanBlobs, 5);
  const text = renderReport(report);
  assert.match(text, /orphan blobs \(uploaded, no committed row\): 5/);
  assert.doesNotMatch(text, /boom|secret detail/);
});

test('--allow-partial keeps the good rows; the failed one has no row and no blob is orphaned', async () => {
  await reset();
  const store = new MemoryStore();
  store.failFor = (p) => p.fileName === 'Panduan.pdf';
  const report = await runImport(opts({ commit: true, allowPartial: true, blobStore: store }));
  assert.equal(report.committed, true);
  assert.equal(await countLibrary(), 3);
  assert.equal((await getDb().select().from(courseFiles).where(eq(courseFiles.id, 'v1-fl1'))).length, 0);
  assert.equal(report.blobs!.orphanBlobs, 0);
});

test('a database failure after the uploads rolls the rows back and counts every uploaded blob as an orphan', async () => {
  await reset();
  const store = new MemoryStore();
  // a check constraint that only the library insert for the second course trips over
  await getDb().execute(sql`ALTER TABLE course_files ADD CONSTRAINT zz_test_block CHECK (id <> 'v1-flMulti-crs2')`);
  try {
    const report = await runImport(opts({ commit: true, blobStore: store }));
    assert.equal(report.committed, false);
    assert.equal(await countLibrary(), 0);
    assert.deepEqual(tbl(report, 'file_library').failed.map((f) => f.id), ['flMulti']);
    assert.match(tbl(report, 'file_library').failed[0].reason, /^db_error_/);
    assert.equal(report.blobs!.orphanBlobs, report.blobs!.uploaded);
    assert.ok(report.blobs!.orphanBlobs > 0);
  } finally {
    await getDb().execute(sql`ALTER TABLE course_files DROP CONSTRAINT zz_test_block`);
  }
});

test('stage 4 alone (after stages 1 and 2 were committed): dry run changes nothing, commit links the files', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, stages: parseStageList(['1', '2']).stages, commit: true });
  const store = new MemoryStore();
  const dry = await runImport(opts({ stages: parseStageList(['4']).stages, blobStore: store }));
  assert.equal(dry.ok, true, renderReport(dry));
  assert.equal(dry.blobs!.sourcesChecked, 6);
  assert.equal(await countLibrary(), 0);
  assert.equal(store.statCalls + store.uploadCalls, 0);
  const live = await runImport(opts({ stages: parseStageList(['4']).stages, commit: true, blobStore: store }));
  assert.equal(live.ok, true, renderReport(live));
  assert.equal(await countLibrary(), 4);
  assert.equal(store.objects.size, 6);
});

test('stage 4 alone: a database failure after the pre-transaction uploads leaves no rows and counts the orphans', async () => {
  await reset();
  await runImport({ snapshotPath: snapshot, stages: parseStageList(['1', '2']).stages, commit: true });
  const store = new MemoryStore();
  await getDb().execute(sql`ALTER TABLE course_files ADD CONSTRAINT zz_test_block CHECK (id <> 'v1-flText')`);
  try {
    const report = await runImport(opts({ stages: parseStageList(['4']).stages, commit: true, blobStore: store }));
    assert.equal(report.committed, false);
    assert.equal(await countLibrary(), 0);
    assert.equal((await getDb().select().from(submissions).where(like(submissions.attachmentStoragePath, 'courses/%'))).length, 0);
    assert.equal(report.blobs!.uploaded, 6);
    assert.equal(report.blobs!.orphanBlobs, 6);
    // the next run reuses the orphans: same keys, same sizes
    await getDb().execute(sql`ALTER TABLE course_files DROP CONSTRAINT zz_test_block`);
    const retry = await runImport(opts({ stages: parseStageList(['4']).stages, commit: true, blobStore: store }));
    assert.equal(retry.ok, true, renderReport(retry));
    assert.equal(retry.blobs!.uploaded, 0);
    assert.equal(retry.blobs!.alreadyInStorage, 6);
  } finally {
    await getDb().execute(sql`ALTER TABLE course_files DROP CONSTRAINT IF EXISTS zz_test_block`);
  }
});

test('stage 4 files stage 1 and 2 data do not exist yet: courses and submissions are skipped by reason, not uploaded', async () => {
  await reset();
  const store = new MemoryStore();
  const r = await runImport(opts({ stages: parseStageList(['4']).stages, commit: true, blobStore: store }));
  assert.equal(r.ok, true, renderReport(r));
  assert.equal(store.uploadCalls, 0);
  assert.equal(tbl(r, 'file_library').inserted, 0);
  assert.equal(tbl(r, 'file_library').skipped.course_not_imported.count, 14);
  assert.equal(tbl(r, 'assignment_submissions (attachments)').skipped.submission_not_in_target.count, 5);
});

test('the report holds only ids, counts and reason codes: no file names, titles, paths or personal data', async () => {
  await reset();
  const store = new MemoryStore();
  const report = await runImport(opts({ commit: true, blobStore: store }));
  const text = renderReport(report);
  for (const leak of ['Panduan', 'panduan_abc', 'Slides', 'slides_', 'catatan', 'esai_', 'b_1.pdf', 'Catatan', 'Tool.exe', 'outside', 'Evil', storage, dir, 'pbc_synth', 'courses/v1-', 'example.test', 'Siti', 'Budi']) {
    assert.ok(!text.includes(leak), `report leaks ${leak}`);
  }
  const dry = renderReport(await runImport(opts()));
  for (const leak of ['Panduan', 'panduan_abc', storage, 'outside']) assert.ok(!dry.includes(leak), `dry report leaks ${leak}`);
});

test('collection ids: from _collections, from --v1-collections, or found by scanning the directories', async () => {
  await reset();
  // no _collections rows: the two-level directory is scanned for the record id
  const scanned = await runImport(opts({ snapshotPath: snapshotNoColl, v1FilesDir: storageNoColl, commit: true, blobStore: new MemoryStore() }));
  assert.equal(scanned.ok, true, renderReport(scanned));
  assert.equal(tbl(scanned, 'file_library').inserted, 4);
  assert.equal(tbl(scanned, 'assignment_submissions (attachments)').updated, 2);
  // a wrong id from the mapping still finds the files by scanning
  await reset();
  const mapped = await runImport(opts({ snapshotPath: snapshotNoColl, v1FilesDir: storageNoColl, v1Collections: { file_library: 'wrong', assignment_submissions: FILE_COLLECTIONS.submissions }, blobStore: new MemoryStore() }));
  assert.equal(mapped.ok, true, renderReport(mapped));
  assert.equal(mapped.blobs!.sourcesChecked, 6);
});

test('path safety: separators, .., NUL and symlinks are rejected; the file stays inside the storage root', () => {
  for (const bad of ['', '.', '..', '../x', 'a/b', 'a\\b', 'x\u0000y', 'a..b', '/abs']) assert.equal(isSafeSegment(bad), false, JSON.stringify(bad));
  for (const ok of ['file_abc.pdf', 'p4nd4.PDF', 'a b.pdf']) assert.equal(isSafeSegment(ok), true, ok);
  const src = new FileSource(storage, { file_library: FILE_COLLECTIONS.library, assignment_submissions: FILE_COLLECTIONS.submissions });
  const reason = (rec: string, name: string, table = 'file_library') => {
    const r = src.resolve(table, rec, name);
    return r.ok ? 'ok' : r.reason;
  };
  assert.equal(reason('fl1', 'panduan_abc.pdf'), 'ok');
  assert.equal(reason('fl1', '../fl1/panduan_abc.pdf'), 'path_unsafe');
  assert.equal(reason('..', 'x'), 'path_unsafe');
  assert.equal(reason('fl1', 'x\u0000y.pdf'), 'path_unsafe');
  assert.equal(reason('fl1', 'a/b.pdf'), 'path_unsafe');
  assert.equal(reason('flLink', 'tautan_aaaaaaaaaa.pdf'), 'symlink_rejected');
  assert.equal(reason('fl1', 'nope.pdf'), 'file_missing');
  assert.equal(reason('ghost', 'nope.pdf'), 'file_missing');
  assert.equal(new FileSource(storage, { file_library: '../etc' }).resolve('file_library', 'fl1', 'panduan_abc.pdf').ok, false);
  // a symlinked record directory is not followed either
  const linkRoot = fs.mkdtempSync(path.join(dir, 'link-'));
  fs.mkdirSync(path.join(linkRoot, 'coll'));
  fs.symlinkSync(path.join(storage, FILE_COLLECTIONS.library, 'fl1'), path.join(linkRoot, 'coll', 'fl1'));
  const linked = new FileSource(linkRoot, { file_library: 'coll' });
  const r = linked.resolve('file_library', 'fl1', 'panduan_abc.pdf');
  assert.equal(r.ok, false);
  assert.throws(() => new FileSource(path.join(dir, 'does-not-exist')), /existing directory/);
});

test('file metadata helpers follow the v2 upload rules', () => {
  assert.equal(detectFileKind('A.PDF'), 'pdf');
  assert.equal(detectFileKind('a.pptx'), 'slides');
  assert.equal(detectFileKind('a.csv'), 'dataset');
  assert.equal(detectFileKind('a.webp'), 'image');
  assert.equal(detectFileKind('a.m4a'), 'audio');
  assert.equal(detectFileKind('a.docx'), 'doc');
  assert.equal(mimeFor('x.pdf'), 'application/pdf');
  assert.equal(mimeFor('x.unknown'), 'application/octet-stream');
  assert.equal(sizeLabel(10), '10 B');
  assert.equal(sizeLabel(1536), '1.5 KB');
  assert.equal(sizeLabel(3 * 1024 * 1024), '3.0 MB');
  assert.equal(stripPocketBaseSuffix('panduan_abcdefghij1.pdf'), 'panduan_abcdefghij1.pdf'); // 11 chars: not a PocketBase suffix
  assert.equal(stripPocketBaseSuffix('panduan_abcdefghij.pdf'), 'panduan.pdf');
});

test('CLI: stage 4 needs --v1-files (exit 2); dry run then commit report the files without personal data', () => {
  const cwd = path.resolve(import.meta.dirname, '../..');
  const pg = path.join(dir, 'cli-pg4');
  const run = (args: string[], env: Record<string, string> = {}) =>
    spawnSync('npx', ['tsx', 'scripts/import-v1/run.ts', ...args], {
      cwd,
      env: { ...process.env, NODE_ENV: 'test', PGLITE_DATA_DIR: pg, DATABASE_URL: '', SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', ...env },
      encoding: 'utf8',
      timeout: 180_000,
    });
  const noDir = run(['--snapshot', snapshot, '--stages', '4']);
  assert.equal(noDir.status, 2);
  assert.match(noDir.stderr, /--v1-files/);
  assert.equal(run(['--snapshot', snapshot, '--stages', '4', '--v1-files', storage, '--upload-concurrency', '99']).status, 2);
  assert.equal(run(['--snapshot', snapshot, '--stages', '1,2']).status, 0);
  const dry = run(['--snapshot', snapshot, '--stages', '4', '--v1-files', storage]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /stages: libraryfiles, submissionfiles/);
  assert.match(dry.stdout, /usable source files: 0/); // stages 1 and 2 were only dry-run: nothing to link yet
  assert.doesNotMatch(dry.stdout, /Panduan|panduan_abc/);
  // commit without Supabase configured must refuse rather than write to a local folder
  const live = run(['--snapshot', snapshot, '--stages', '4', '--v1-files', storage, '--commit']);
  assert.equal(live.status, 2);
  assert.match(live.stderr, /SUPABASE_URL/);
});


test('stages 1 to 5 together: live class file elements point at the files stage 4 just imported, a second run changes nothing', async () => {
  await reset();
  const store = new MemoryStore();
  const all = parseStageList(['1', '2', '3', '4', '5']).stages;
  const run = (commit: boolean) => runImport({ snapshotPath: snapshotLive, stages: all, v1FilesDir: storageLive, commit, blobStore: store });
  const dry = await run(false);
  assert.equal(dry.ok, true, renderReport(dry));
  assert.equal((await getDb().select().from(liveSessions)).length, 0, 'the dry run wrote nothing');
  const report = await run(true);
  assert.equal(report.ok, true, renderReport(report));
  const [sc10] = await getDb().select().from(liveSessions).where(eq(liveSessions.id, 'v1-sc10'));
  const els = sc10.elements as Array<{ id: string; type: string; mediaName?: string; mediaSizeKb?: number }>;
  const file = els.find((e) => e.id === 'v1-aQuiz-20');
  assert.deepEqual([file?.type, file?.mediaName], ['link_file', 'Panduan.pdf'], 'named after the course file stage 4 created');
  assert.equal(file?.mediaSizeKb, 1);
  assert.equal((file as { linkUrl?: string } | undefined)?.linkUrl, '/api/files/v1-fl1/download', 'the link uses the download redirect of the file stage 4 created');
  const [att] = await getDb().select().from(liveAttempts).where(eq(liveAttempts.id, 'v1-sp10a'));
  assert.equal(att.score, 75);
  const snapshotOfDb = async () => JSON.stringify([await getDb().select().from(liveSessions).orderBy(liveSessions.id), await getDb().select().from(liveAttempts).orderBy(liveAttempts.id)]);
  const before = await snapshotOfDb();
  const again = await run(true);
  assert.equal(again.ok, true);
  assert.ok(again.tables.every((t) => t.inserted === 0 && t.updated === 0 && t.failed.length === 0), renderReport(again));
  assert.equal(await snapshotOfDb(), before);
});
