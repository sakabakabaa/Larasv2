// Stage 4 of the one-way LARAS v1 -> Larasv2 import: files and attachments.
//   libraryfiles    v1 file_library records (+ blobs)  -> course_files (+ objects in the private bucket)
//   submissionfiles v1 submission attachments (+ blobs) -> submissions.attachment_storage_path
// Three steps so the database transaction never waits on a long upload when stage 4 runs alone:
//   planFiles   reads the target, checks every source file (no upload, no write)
//   runBlobs    commit only: uploads each blob once (idempotent, bounded concurrency)
//   writeFiles  inserts/updates the rows in the transaction, one savepoint per row
// Same rules as stages 1 to 3: deterministic v1-<id> ids, fill-only on re-runs, ids/counts/reason codes in the report.
import { and, eq, isNull, like } from 'drizzle-orm';
import { courseFiles, courses, submissions } from '../../server/db/schema.ts';
import { buildPrivateFileStoragePath } from '../../server/storageService.ts';
import type { V1Source } from './v1Source.ts';
import { guarded, type Tx } from './dbUtil.ts';
import type { BlobSummary, TableReport } from './report.ts';
import { FileSource, type ResolvedFile } from './filesSource.ts';
import { mapLimit, type BlobStore } from './blobStore.ts';
import { MAX_UPLOAD_BYTES, detectFileKind, extOf, isTextLike, isUnsupportedType, mimeFor, sizeLabel, stripPocketBaseSuffix, uploadedLabel } from './fileMeta.ts';
import { V1_ID_PREFIX, mapSubmissionStatus, parsePbDate, relationId, relationIds, str, targetId, type Row } from './transform.ts';
import { chainOrder } from './importerStage2.ts';

/** v1 file_library status values that mean the file was removed or shelved; v2 gets it in the trash (restorable). */
const TRASHED_STATUS = new Set(['archived', 'deleted', 'trashed', 'removed']);
const TEXT_PREFIX_BYTES = 80_000; // 20 000 characters at up to 4 bytes each (the v2 submission route keeps 20 000)

interface BaseJob {
  report: TableReport;
  /** v1 record id (what the report lists). */
  v1Id: string;
  courseId: string;
  fileId: string;
  /** File name used for the storage key (sanitized by the v2 scheme). */
  name: string;
  mime: string;
  file: ResolvedFile;
  storagePath: string;
  wantText: boolean;
  // Filled by runBlobs (commit only).
  outcome?: 'uploaded' | 'exists' | 'failed';
  checksum?: string;
  text?: string;
}
interface LibraryJob extends BaseJob {
  kind: 'library';
  rowId: string;
  createdAt: Date;
  updatedAt: Date;
  trashed: boolean;
}
interface SubmissionJob extends BaseJob {
  kind: 'submission';
  rowId: string;
  setName: boolean;
}
export type FileJob = LibraryJob | SubmissionJob;

export interface FilesContext {
  source: FileSource;
  /** null in a dry run: nothing is ever read from or written to storage. */
  store: BlobStore | null;
  concurrency: number;
  summary: BlobSummary;
}

export interface FilesPlan {
  jobs: FileJob[];
}

export interface FilesReports {
  library: TableReport | null;
  submissions: TableReport | null;
}

type Check = { ok: true; file: ResolvedFile } | { ok: false; reason: string };

/** Policy and disk checks for one v1 file, in a fixed order. Never uses a name or path in its result. */
function checkSource(ctx: FilesContext, v1Table: string, recordId: string, storedName: string, displayName: string): Check {
  if (!storedName) return { ok: false, reason: 'file_name_missing' };
  const res = ctx.source.resolve(v1Table, recordId, storedName);
  if (!res.ok) return { ok: false, reason: res.reason };
  if (isUnsupportedType(storedName) || isUnsupportedType(displayName)) return { ok: false, reason: 'unsupported_type' };
  if (res.file.sizeBytes === 0) return { ok: false, reason: 'empty_file' };
  if (res.file.sizeBytes > MAX_UPLOAD_BYTES) return { ok: false, reason: 'oversize' };
  return res;
}

const noteN = (t: TableReport, reason: string, id: string, n: number): void => {
  for (let i = 0; i < n; i += 1) t.note(reason, id);
};

// ------------------------------------------------------------------- plan

export async function planFiles(tx: Tx, src: V1Source, ctx: FilesContext, reports: FilesReports): Promise<FilesPlan> {
  const jobs: FileJob[] = [];
  // The key is the v2 scheme (courses/<course>/<file>/<name>), the same with and without a store.
  const keyFor = (courseId: string, fileId: string, name: string): string => buildPrivateFileStoragePath({ courseId, fileId, fileName: name });

  if (reports.library) {
    const t = reports.library;
    const courseIds = new Set((await tx.select({ id: courses.id }).from(courses).where(like(courses.id, `${V1_ID_PREFIX}%`))).map((c) => c.id));
    const existing = new Set((await tx.select({ id: courseFiles.id }).from(courseFiles).where(like(courseFiles.id, `${V1_ID_PREFIX}%`))).map((f) => f.id));

    for (const r of src.fileLibraryRows()) {
      const v1Id = str(r.id);
      const links = relationIds(r.course);
      const files = relationIds(r.file);
      const stored = files[0] ?? '';
      if (files.length > 1) noteN(t, 'extra_file_not_imported', v1Id, files.length - 1);
      if (links.length === 0) {
        t.read += 1;
        t.skip('no_course_linked', v1Id);
        continue;
      }
      const title = str(r.title).slice(0, 200);
      const ext = extOf(stored);
      let name = title || stripPocketBaseSuffix(stored);
      let nameExtAdded = false;
      if (title && ext && extOf(title) !== ext) {
        name = `${title}.${ext}`;
        nameExtAdded = true;
      }
      const status = str(r.status).toLowerCase();
      const trashed = TRASHED_STATUS.has(status);
      const created = parsePbDate(r.created) ?? new Date();
      const updated = parsePbDate(r.updated) ?? created;
      let checked: Check | undefined; // one disk check per record, the blob is uploaded once per linked course

      for (let i = 0; i < links.length; i += 1) {
        t.read += 1;
        const v1Course = links[i];
        const courseId = targetId(v1Course);
        const rowId = i === 0 ? targetId(v1Id) : `${targetId(v1Id)}-${v1Course}`;
        if (!courseIds.has(courseId)) {
          t.skip('course_not_imported', v1Id);
          continue;
        }
        if (existing.has(rowId)) {
          t.unchanged += 1;
          continue;
        }
        checked ??= checkSource(ctx, 'file_library', v1Id, stored, name);
        if (!checked.ok) {
          t.skip(checked.reason, v1Id);
          continue;
        }
        if (nameExtAdded) t.note('extension_appended_to_name', v1Id);
        if (trashed) t.note('status_archived_imported_as_trashed', v1Id);
        const v1Size = Number(r.size);
        if (v1Size > 0 && v1Size !== checked.file.sizeBytes) t.note('size_differs_from_v1_record', v1Id);
        const fileId = rowId;
        jobs.push({
          kind: 'library', report: t, v1Id, rowId, courseId, fileId, name, mime: mimeFor(name), file: checked.file,
          storagePath: keyFor(courseId, fileId, name), wantText: false, createdAt: created, updatedAt: updated, trashed,
        });
      }
    }
  }

  if (reports.submissions) {
    const t = reports.submissions;
    const rows = await tx
      .select({
        id: submissions.id, courseId: submissions.courseId, assignmentId: submissions.assignmentId, studentId: submissions.studentId,
        attachmentName: submissions.attachmentName, attachmentStoragePath: submissions.attachmentStoragePath, attachmentText: submissions.attachmentText,
      })
      .from(submissions)
      .where(like(submissions.id, `${V1_ID_PREFIX}%`));
    const byId = new Map(rows.map((s) => [s.id, s]));

    // The same chains stage 2 builds: every row of a student for an assignment, in revision order. v2 keeps one
    // attachment per submission: the first file of the latest handed-in row.
    interface Cand { row: Row; draft: boolean; files: string[] }
    const chains = new Map<string, Cand[]>();
    for (const r of src.assignmentSubmissions()) {
      const key = `${targetId(relationId(r.assignment))}\0${targetId(relationId(r.owner))}`;
      chains.set(key, [...(chains.get(key) ?? []), { row: r, draft: mapSubmissionStatus(r.status).draft, files: relationIds(r.files) }]);
    }

    for (const [key, all] of chains) {
      const [asgId, studentId] = key.split('\0');
      const sorted = [...all].sort((a, b) => chainOrder(a.row, b.row));
      const handedIn = sorted.filter((c) => !c.draft);
      const latest = handedIn.length ? handedIn[handedIn.length - 1] : sorted[sorted.length - 1];
      const rootId = str(sorted[0].row.id);
      const v1Id = str(latest.row.id);
      for (const c of sorted) {
        if (c === latest || c.files.length === 0) continue;
        noteN(t, c.draft ? 'draft_attachment_not_imported' : 'earlier_revision_attachment_not_imported', str(c.row.id), c.files.length);
      }
      if (handedIn.length === 0 || latest.files.length === 0) continue; // a draft chain has no attachment in v2
      if (latest.files.length > 1) noteN(t, 'extra_attachment_not_imported', v1Id, latest.files.length - 1);

      t.read += 1;
      const rowId = targetId(rootId);
      const cur = byId.get(rowId);
      if (!cur || cur.assignmentId !== asgId || cur.studentId !== studentId) {
        t.skip('submission_not_in_target', v1Id);
        continue;
      }
      if (cur.attachmentStoragePath) {
        t.unchanged += 1;
        continue;
      }
      const stored = latest.files[0];
      const checked = checkSource(ctx, 'assignment_submissions', v1Id, stored, stored);
      if (!checked.ok) {
        t.skip(checked.reason, v1Id);
        continue;
      }
      const fileId = `sub-${rowId}`;
      const mime = mimeFor(stored);
      jobs.push({
        kind: 'submission', report: t, v1Id, rowId, courseId: cur.courseId, fileId, name: stored, mime, file: checked.file,
        storagePath: keyFor(cur.courseId, fileId, stored), wantText: !cur.attachmentText && isTextLike(stored, mime), setName: !cur.attachmentName,
      });
    }
  }

  ctx.summary.sourcesChecked += jobs.length;
  ctx.summary.bytesChecked += jobs.reduce((n, j) => n + j.file.sizeBytes, 0);
  return { jobs };
}

// ------------------------------------------------------------------ blobs

/** Uploads every planned blob once. A blob already in the bucket with the same size is not uploaded again. */
export async function runBlobs(plan: FilesPlan, ctx: FilesContext): Promise<void> {
  const store = ctx.store;
  if (!store) return;
  await mapLimit(plan.jobs, ctx.concurrency, async (job) => {
    try {
      const present = await store.stat(job.storagePath);
      if (present && present.sizeBytes === job.file.sizeBytes) {
        job.checksum = await ctx.source.sha256(job.file);
        job.outcome = 'exists';
        ctx.summary.alreadyInStorage += 1;
      } else {
        const buffer = await ctx.source.read(job.file);
        const meta = await store.upload({ courseId: job.courseId, fileId: job.fileId, fileName: job.name, buffer, mimeType: job.mime });
        if (meta.storagePath !== job.storagePath) throw new Error('key_mismatch');
        job.checksum = meta.checksumSha256;
        job.outcome = 'uploaded';
        ctx.summary.uploaded += 1;
        ctx.summary.uploadedBytes += buffer.byteLength;
      }
      if (job.wantText) job.text = (await ctx.source.readPrefix(job.file, TEXT_PREFIX_BYTES)).toString('utf8').slice(0, 20_000);
    } catch {
      job.outcome = 'failed';
      ctx.summary.uploadFailed += 1;
    }
  });
}

// ------------------------------------------------------------------ write

/** Inserts the library rows and links the submission attachments. Returns how many uploaded blobs now have a row. */
export async function writeFiles(tx: Tx, plan: FilesPlan, ctx: FilesContext): Promise<number> {
  let linked = 0;
  for (const job of plan.jobs) {
    const t = job.report;
    if (ctx.store && job.outcome !== 'uploaded' && job.outcome !== 'exists') {
      t.fail(job.v1Id, 'upload_failed');
      continue;
    }
    const checksum = job.checksum ?? null; // a dry run has no checksum (nothing is read)
    let ok: boolean;
    if (job.kind === 'library') {
      const label = sizeLabel(job.file.sizeBytes);
      const uploaded = uploadedLabel(job.createdAt);
      ok = await guarded(tx, t, job.v1Id, async (sp) => {
        await sp.insert(courseFiles).values({
          id: job.rowId,
          courseId: job.courseId,
          folderId: null,
          name: job.name,
          kind: detectFileKind(job.name),
          size: label,
          sizeBytes: job.file.sizeBytes,
          mimeType: job.mime,
          storagePath: job.storagePath,
          checksumSha256: checksum,
          uploadedAt: uploaded,
          extractedText: '',
          // v2 attaches new uploads to AI context, but an imported file has no extracted text yet: the lecturer opts in.
          attachedToAI: false,
          starred: false,
          tags: [],
          trashed: job.trashed,
          deletedAt: job.trashed ? job.updatedAt : null,
          versions: [{ id: `fv-${job.rowId}`, label: 'v1.0 — Initial upload', savedAt: uploaded, size: label, extractedText: '' }],
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
        });
      });
      if (ok) t.inserted += 1;
    } else {
      ok = await guarded(tx, t, job.v1Id, async (sp) => {
        // Fill-only: a submission that already has a stored file is never touched (and updatedAt is left alone).
        await sp
          .update(submissions)
          .set({
            attachmentStoragePath: job.storagePath,
            ...(job.setName ? { attachmentName: job.name } : {}),
            ...(job.text !== undefined ? { attachmentText: job.text } : {}),
          })
          .where(and(eq(submissions.id, job.rowId), isNull(submissions.attachmentStoragePath)));
      });
      if (ok) t.updated += 1;
    }
    if (ok && job.outcome === 'uploaded') linked += 1;
  }
  return linked;
}
