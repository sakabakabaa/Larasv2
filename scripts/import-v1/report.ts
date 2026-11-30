// Import report. Only v1 record ids, counts and short reason codes are ever recorded here:
// never emails, NIMs, names, password hashes or database error messages.

export interface SkipBucket {
  count: number;
  ids: string[];
}

export class TableReport {
  read = 0;
  inserted = 0;
  updated = 0;
  unchanged = 0;
  skipped: Record<string, SkipBucket> = {};
  failed: Array<{ id: string; reason: string }> = [];
  notes: Record<string, SkipBucket> = {};

  constructor(
    readonly stage: string,
    readonly v1Table: string,
    readonly v2Table: string
  ) {}

  skip(reason: string, id: string, listId = true): void {
    const b = (this.skipped[reason] ??= { count: 0, ids: [] });
    b.count += 1;
    if (listId) b.ids.push(id);
  }
  skipMany(reason: string, n: number): void {
    if (n <= 0) return;
    const b = (this.skipped[reason] ??= { count: 0, ids: [] });
    b.count += n;
  }
  note(reason: string, id: string, listId = false): void {
    const b = (this.notes[reason] ??= { count: 0, ids: [] });
    b.count += 1;
    if (listId) b.ids.push(id);
  }
  fail(id: string, reason: string): void {
    this.failed.push({ id, reason });
  }
  get skippedTotal(): number {
    return Object.values(this.skipped).reduce((s, b) => s + b.count, 0);
  }
  /** Rows that exist in the target after this run (excludes skipped and failed). */
  get presentInTarget(): number {
    return this.inserted + this.updated + this.unchanged;
  }
}

export interface NotImportedGroup {
  label: string;
  tables: Array<{ table: string; rows: number }>;
}

export interface Comparison {
  label: string;
  source: number;
  skipped: number;
  failed: number;
  expectedInTarget: number;
  actualInTarget: number;
  ok: boolean;
}

export interface UnmappedFields {
  table: string;
  fields: Array<{ field: string; rows: number }>;
}

/** Stage 4 blob totals. Counts and bytes only. Reason counts for files that could not be used are in the table skips. */
export interface BlobSummary {
  /** Files that passed every check (exist, safe path, supported type, within the size ceiling). */
  sourcesChecked: number;
  bytesChecked: number;
  /** Commit only: blobs uploaded now, blobs that were already in the bucket with the same size, failed uploads. */
  uploaded: number;
  uploadedBytes: number;
  alreadyInStorage: number;
  uploadFailed: number;
  /** Blobs uploaded by this run that no committed row points to (the transaction rolled back, or a row failed). */
  orphanBlobs: number;
  concurrency: number;
}

export const emptyBlobSummary = (concurrency: number): BlobSummary => ({
  sourcesChecked: 0, bytesChecked: 0, uploaded: 0, uploadedBytes: 0, alreadyInStorage: 0, uploadFailed: 0, orphanBlobs: 0, concurrency,
});

/** Stage 5 totals. Counts only. Reason counts for rows that were skipped are in the table reports. */
export interface LiveContentSummary {
  /** Classes with activities that were looked at, and what happened to their content. */
  sessions: { considered: number; written: number; unchanged: number };
  /** Activities in the sessions that were written. */
  activitiesWritten: number;
  /** Elements written by this run, by type. */
  elementsCreated: Record<string, number>;
  /** Content that was not carried over (in the sessions written by this run), by reason. */
  contentDropped: Record<string, number>;
  /** Worksheet answer keys in the sessions written by this run: items keyed by element type, reference answers, items without a key, ... */
  worksheetKeys: Record<string, number>;
  /** Student results (live_attempts) filled, already as imported, and left alone (by reason). */
  attempts: { filled: number; unchanged: number; skipped: Record<string, number> };
  answersMapped: number;
  answersDropped: Record<string, number>;
  /** live_attempts that got a score, and how many v1 activity scores went into those means. */
  scoresSet: number;
  activityScoresAveraged: number;
  /** Sessions whose elements got points (session maximum exactly 100) / sessions with nothing to score. */
  sessionsScored: number;
  sessionsWithoutScorable: number;
}

export const emptyLiveContentSummary = (): LiveContentSummary => ({
  sessions: { considered: 0, written: 0, unchanged: 0 },
  activitiesWritten: 0,
  elementsCreated: {},
  contentDropped: {},
  worksheetKeys: {},
  attempts: { filled: 0, unchanged: 0, skipped: {} },
  answersMapped: 0,
  answersDropped: {},
  scoresSet: 0,
  activityScoresAveraged: 0,
  sessionsScored: 0,
  sessionsWithoutScorable: 0,
});

export interface ImportReport {
  mode: 'dry-run' | 'commit';
  committed: boolean;
  driver: string;
  stages: string[];
  tables: TableReport[];
  notImported: NotImportedGroup[];
  adminAccountsNotImported: number;
  /** Stage 2 columns with a value that have no v2 field (names and row counts only). */
  unmappedFields: UnmappedFields[];
  comparison: Comparison[];
  /** Present when stage 4 ran. */
  blobs?: BlobSummary;
  /** Present when stage 5 ran. */
  liveContent?: LiveContentSummary;
  stageFailures: Record<string, number>;
  ok: boolean;
}

const MAX_IDS = 20;
const fmtIds = (ids: string[]): string =>
  ids.length === 0 ? '' : ` [${ids.slice(0, MAX_IDS).join(', ')}${ids.length > MAX_IDS ? `, +${ids.length - MAX_IDS} more` : ''}]`;

export function renderReport(r: ImportReport): string {
  const out: string[] = [];
  out.push(`LARAS v1 import | mode: ${r.mode}${r.mode === 'dry-run' ? ' (rolled back, nothing written)' : r.committed ? ' (COMMITTED)' : ' (NOT committed: rolled back)'} | target: ${r.driver}`);
  out.push(`stages: ${r.stages.join(', ')}`);
  let lastStage = '';
  for (const t of r.tables) {
    if (t.stage !== lastStage) {
      out.push('', `== stage: ${t.stage}${r.stageFailures[t.stage] ? `  (FAILED rows: ${r.stageFailures[t.stage]})` : ''}`);
      lastStage = t.stage;
    }
    out.push(
      `  ${t.v1Table} -> ${t.v2Table}: read ${t.read}, inserted ${t.inserted}, updated ${t.updated}, unchanged ${t.unchanged}, skipped ${t.skippedTotal}, failed ${t.failed.length}`
    );
    for (const [reason, b] of Object.entries(t.skipped)) out.push(`      skipped ${reason}: ${b.count}${fmtIds(b.ids)}`);
    for (const [reason, b] of Object.entries(t.notes)) out.push(`      note ${reason}: ${b.count}${fmtIds(b.ids)}`);
    if (t.failed.length) {
      const byReason = new Map<string, string[]>();
      for (const f of t.failed) byReason.set(f.reason, [...(byReason.get(f.reason) ?? []), f.id]);
      for (const [reason, ids] of byReason) out.push(`      FAILED ${reason}: ${ids.length}${fmtIds(ids)}`);
    }
  }
  out.push('', '== v1 data intentionally NOT imported (row counts only)');
  out.push(`  admin accounts (v1 users with role admin): ${r.adminAccountsNotImported}`);
  for (const g of r.notImported) {
    const total = g.tables.reduce((s, t) => s + t.rows, 0);
    out.push(`  ${g.label}: ${total} rows in ${g.tables.length} tables`);
    out.push(`      ${g.tables.map((t) => `${t.table}=${t.rows}`).join(', ') || '(none)'}`);
  }
  for (const u of r.unmappedFields) {
    out.push(`  ${u.table} columns with no v2 field: ${u.fields.map((f) => `${f.field}=${f.rows}`).join(', ') || '(none)'}`);
  }
  if (r.blobs) {
    const b = r.blobs;
    out.push('', '== files and blobs (stage 4)');
    out.push(`  usable source files: ${b.sourcesChecked}, ${b.bytesChecked} bytes${r.mode === 'dry-run' ? ' (dry run: nothing was read or uploaded)' : ''}`);
    if (r.mode === 'commit') {
      out.push(`  uploaded: ${b.uploaded} (${b.uploadedBytes} bytes), already in storage with the same size: ${b.alreadyInStorage}, failed uploads: ${b.uploadFailed}`);
      out.push(`  orphan blobs (uploaded, no committed row): ${b.orphanBlobs}`);
    }
    out.push(`  upload concurrency: ${b.concurrency}`);
  }
  if (r.liveContent) {
    const c = r.liveContent;
    const list = (m: Record<string, number>): string => Object.entries(m).map(([k, v]) => `${k}=${v}`).join(', ') || '(none)';
    out.push('', '== live class content and results (stage 5)');
    out.push(`  sessions: considered ${c.sessions.considered}, written ${c.sessions.written}, unchanged ${c.sessions.unchanged}, with points ${c.sessionsScored}, nothing to score ${c.sessionsWithoutScorable}`);
    out.push(`  activities written: ${c.activitiesWritten}; elements created: ${list(c.elementsCreated)}`);
    out.push(`  content not carried over: ${list(c.contentDropped)}`);
    out.push(`  worksheet answer keys: ${list(c.worksheetKeys)}`);
    out.push(`  student results: filled ${c.attempts.filled}, unchanged ${c.attempts.unchanged}, left alone or skipped: ${list(c.attempts.skipped)}`);
    out.push(`  answers mapped: ${c.answersMapped}; answers dropped: ${list(c.answersDropped)}`);
    out.push(`  scores set: ${c.scoresSet} (from ${c.activityScoresAveraged} v1 activity scores)`);
  }
  out.push('', '== source vs target');
  for (const c of r.comparison) {
    out.push(
      `  ${c.label}: source ${c.source}, skipped ${c.skipped}, failed ${c.failed}, expected in target ${c.expectedInTarget}, actual in target (v1- ids) ${c.actualInTarget}  ${c.ok ? 'OK' : 'MISMATCH'}`
    );
  }
  out.push('', r.ok ? 'RESULT: OK' : 'RESULT: FAILED (see FAILED / MISMATCH lines above)');
  return out.join('\n');
}
