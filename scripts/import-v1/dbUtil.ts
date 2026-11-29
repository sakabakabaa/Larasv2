// Shared database helpers for the importer stages.
import { getDb } from '../../server/db/client.ts';
import type { TableReport } from './report.ts';

export type Db = ReturnType<typeof getDb>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Short, data-free reason for a failed write. Never includes the driver message (it can quote values). */
export function dbReason(err: unknown): string {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 4; depth++) {
    const code = (cur as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return `db_error_${code}`;
    cur = (cur as { cause?: unknown }).cause;
  }
  return 'write_error';
}

/** Runs one row's write in a savepoint so a failure does not abort the whole transaction. */
export async function guarded(tx: Tx, t: TableReport, id: string, fn: (sp: Tx) => Promise<void>): Promise<boolean> {
  try {
    await tx.transaction(async (sp) => fn(sp as unknown as Tx));
    return true;
  } catch (err) {
    t.fail(id, dbReason(err));
    return false;
  }
}
