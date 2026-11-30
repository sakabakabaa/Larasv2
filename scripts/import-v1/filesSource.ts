// Read-only access to the v1 (PocketBase) file storage directory: <root>/<collectionId>/<recordId>/<fileName>.
// Every segment comes from v1 data, so it is validated before it touches the file system, and a symlink is never followed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ImportAbort } from './abort.ts';
import { isSafeSegment } from './fileMeta.ts';

/** Reason codes only: no file name, path or error text ever reaches the report. */
export type SourceReason = 'path_unsafe' | 'collection_unresolved' | 'file_missing' | 'symlink_rejected' | 'not_a_regular_file';

export interface ResolvedFile {
  absPath: string;
  sizeBytes: number;
}

export type Resolution = { ok: true; file: ResolvedFile } | { ok: false; reason: SourceReason };

export class FileSource {
  private readonly realRoot: string;
  /** record id -> collection directories that hold a directory of that name (built lazily, only for the fallback). */
  private index: Map<string, string[]> | null = null;

  /**
   * @param collections v1 table name -> PocketBase collection id (from `_collections` and/or --v1-collections).
   */
  constructor(rootDir: string, private readonly collections: Record<string, string> = {}) {
    let real: string;
    try {
      real = fs.realpathSync(rootDir);
      if (!fs.statSync(real).isDirectory()) throw new Error('not a directory');
    } catch {
      throw new ImportAbort('--v1-files must point to an existing directory (the PocketBase `storage` folder).');
    }
    this.realRoot = real;
  }

  private buildIndex(): Map<string, string[]> {
    const idx = new Map<string, string[]>();
    for (const coll of fs.readdirSync(this.realRoot, { withFileTypes: true })) {
      if (!coll.isDirectory() || !isSafeSegment(coll.name)) continue; // symlinked collection directories are not followed
      for (const rec of fs.readdirSync(path.join(this.realRoot, coll.name), { withFileTypes: true })) {
        if (!rec.isDirectory() || !isSafeSegment(rec.name)) continue;
        idx.set(rec.name, [...(idx.get(rec.name) ?? []), coll.name]);
      }
    }
    return idx;
  }

  private check(coll: string, recordId: string, fileName: string): Resolution {
    const abs = path.join(this.realRoot, coll, recordId, fileName);
    let real: string;
    try {
      real = fs.realpathSync(abs);
    } catch (err) {
      return { ok: false, reason: (err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'ENOTDIR' ? 'file_missing' : 'not_a_regular_file' };
    }
    // Any symlink anywhere on the way (even one that stays inside the root) changes the resolved path.
    if (real !== abs) return { ok: false, reason: 'symlink_rejected' };
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) return { ok: false, reason: 'symlink_rejected' };
    if (!st.isFile()) return { ok: false, reason: 'not_a_regular_file' };
    return { ok: true, file: { absPath: abs, sizeBytes: st.size } };
  }

  /**
   * Finds `<root>/<collection>/<recordId>/<fileName>`. The collection id comes from the known mapping; when it is not
   * known (or has no such record directory) the two-level directory is scanned for `<recordId>`.
   */
  resolve(v1Table: string, recordId: string, fileName: string): Resolution {
    if (!isSafeSegment(recordId) || !isSafeSegment(fileName)) return { ok: false, reason: 'path_unsafe' };
    const known = this.collections[v1Table];
    if (known !== undefined && !isSafeSegment(known)) return { ok: false, reason: 'path_unsafe' };
    if (known && fs.existsSync(path.join(this.realRoot, known, recordId))) return this.check(known, recordId, fileName);

    this.index ??= this.buildIndex();
    const candidates = this.index.get(recordId) ?? [];
    if (candidates.length === 0) return { ok: false, reason: 'file_missing' };
    const found = candidates.map((c) => this.check(c, recordId, fileName));
    const good = found.filter((r) => r.ok);
    if (good.length === 1) return good[0];
    if (good.length > 1) return { ok: false, reason: 'collection_unresolved' };
    return found[0];
  }

  /** Opens without following a symlink and reads exactly the size seen at resolve time (a changed file is refused). */
  async read(file: ResolvedFile): Promise<Buffer> {
    const handle = await fs.promises.open(file.absPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const st = await handle.stat();
      if (!st.isFile() || st.size !== file.sizeBytes) throw new Error('source_changed');
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  }

  /** First `maxBytes` of the file, for text extraction. */
  async readPrefix(file: ResolvedFile, maxBytes: number): Promise<Buffer> {
    const handle = await fs.promises.open(file.absPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const buf = Buffer.alloc(Math.min(maxBytes, file.sizeBytes));
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
      return buf.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  /** SHA-256 of the file, streamed (constant memory). */
  async sha256(file: ResolvedFile): Promise<string> {
    const handle = await fs.promises.open(file.absPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const hash = crypto.createHash('sha256');
      for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk as Buffer);
      return hash.digest('hex');
    } finally {
      await handle.close();
    }
  }
}
