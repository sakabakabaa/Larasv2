// Read-only access to a LARAS v1 (PocketBase / SQLite) snapshot.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Row } from './transform.ts';
import { ImportAbort } from './abort.ts';

// Only the columns the importer needs. tokenKey and avatar are never selected.
const USER_COLS = 'id, email, name, password, verified, role, nim, mustChangePassword, recoveryEmail, recoveryEmailVerified, language, created, updated';

export class V1Source {
  private readonly db: DatabaseSync;

  constructor(snapshotPath: string) {
    if (!fs.existsSync(snapshotPath)) throw new ImportAbort('Snapshot file not found.');
    this.db = new DatabaseSync(snapshotPath, { readOnly: true });
  }

  close(): void {
    this.db.close();
  }

  hasTable(name: string): boolean {
    return Boolean(this.db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name = ?").get(name));
  }

  private all(sql: string): Row[] {
    return this.db.prepare(sql).all() as Row[];
  }

  users(): Row[] {
    return this.all(`SELECT ${USER_COLS} FROM users ORDER BY created, id`);
  }
  courses(): Row[] {
    return this.all('SELECT * FROM courses ORDER BY created, id');
  }
  cpl(): Row[] {
    return this.all('SELECT * FROM cpl');
  }
  cpmk(): Row[] {
    return this.all('SELECT * FROM cpmk');
  }
  subCpmk(): Row[] {
    return this.all('SELECT * FROM sub_cpmk');
  }
  assessments(): Row[] {
    return this.all('SELECT * FROM assessments');
  }
  courseSections(): Row[] {
    return this.all('SELECT * FROM course_sections ORDER BY created, id');
  }
  enrollments(): Row[] {
    return this.all('SELECT * FROM enrollments ORDER BY created, id');
  }

  tableCounts(): Array<{ table: string; rows: number }> {
    const names = this.all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map((r) => String(r.name));
    return names.map((table) => {
      const row = this.db.prepare(`SELECT COUNT(*) AS n FROM "${table.replace(/"/g, '""')}"`).get() as { n: number | bigint };
      return { table, rows: Number(row.n) };
    });
  }

  countWhere(table: string, where: string): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE ${where}`).get() as { n: number | bigint };
    return Number(row.n);
  }
}
