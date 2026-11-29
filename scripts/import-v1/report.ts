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
  out.push('', '== source vs target');
  for (const c of r.comparison) {
    out.push(
      `  ${c.label}: source ${c.source}, skipped ${c.skipped}, failed ${c.failed}, expected in target ${c.expectedInTarget}, actual in target (v1- ids) ${c.actualInTarget}  ${c.ok ? 'OK' : 'MISMATCH'}`
    );
  }
  out.push('', r.ok ? 'RESULT: OK' : 'RESULT: FAILED (see FAILED / MISMATCH lines above)');
  return out.join('\n');
}
