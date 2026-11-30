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

  classSessions(): Row[] {
    return this.all('SELECT * FROM class_sessions ORDER BY week, created, id');
  }
  topics(): Row[] {
    return this.all('SELECT * FROM topics');
  }
  assignments(): Row[] {
    return this.all('SELECT * FROM assignments ORDER BY created, id');
  }
  assignmentSubmissions(): Row[] {
    return this.all('SELECT * FROM assignment_submissions ORDER BY created, id');
  }
  attendance(): Row[] {
    return this.all('SELECT * FROM attendance ORDER BY created, id');
  }
  /** Attachment metadata lookups (title, file name, size). No blob is read. */
  fileLibrary(): Row[] {
    return this.all('SELECT id, title, file, size FROM file_library');
  }
  /** Stage 4: every file_library record (title, file name, courses, status, ...). Blob bytes live on disk, not here. */
  fileLibraryRows(): Row[] {
    return this.all('SELECT * FROM file_library ORDER BY created, id');
  }
  /** PocketBase collection ids (the first directory level of the file storage), by collection name. */
  collectionIds(names: readonly string[]): Record<string, string> {
    if (!this.hasTable('_collections')) return {};
    const out: Record<string, string> = {};
    for (const r of this.all('SELECT id, name FROM _collections')) if (names.includes(String(r.name))) out[String(r.name)] = String(r.id);
    return out;
  }
  courseResources(): Row[] {
    return this.all('SELECT id, title, file FROM course_resources');
  }
  gradeComponents(): Row[] {
    return this.all('SELECT * FROM grade_components ORDER BY course, "order", created, id');
  }
  gradeEntries(): Row[] {
    return this.all('SELECT * FROM grade_entries ORDER BY created, id');
  }
  scheduledClasses(): Row[] {
    return this.all('SELECT * FROM scheduled_classes ORDER BY created, id');
  }
  scheduledClassActivities(): Row[] {
    return this.all('SELECT * FROM scheduled_class_activities ORDER BY "class", "position", created, id');
  }
  /** Stage 5: one row per student and activity (answers JSON, percent score, status). */
  scheduledActivityAttempts(): Row[] {
    return this.all('SELECT id, "class", activity, student, answers, complete, finalizedAt, revision, savedAt, score, status, created, updated FROM scheduled_activity_attempts ORDER BY created, id');
  }
  /** Stage 5: only the grading mode is read (to leave ungraded activities out of the score). */
  scheduledGradingSettings(): Row[] {
    return this.all('SELECT id, "class", activity, mode FROM scheduled_grading_settings');
  }
  scheduledClassParticipants(): Row[] {
    return this.all('SELECT * FROM scheduled_class_participants ORDER BY created, id');
  }
  /** Only the NIM link is needed to resolve attendance rows to student accounts. */
  rosterNims(): Row[] {
    return this.all('SELECT id, course, nim FROM course_roster');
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
