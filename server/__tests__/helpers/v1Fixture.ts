// Builds a SYNTHETIC LARAS v1 SQLite snapshot for importer tests. Every value is invented.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

const SCHEMA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../scripts/import-v1/v1-schema.sql');

export const FIXTURE_PASSWORD = 'synthetic-pass-1';
export const FIXTURE_HASH = bcrypt.hashSync(FIXTURE_PASSWORD, 4);

export function insert(db: DatabaseSync, table: string, row: Record<string, unknown>): void {
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(
    ...(Object.values(row) as Array<string | number | null>)
  );
}

const T = (n: number) => `2026-02-${String(10 + n).padStart(2, '0')} 08:00:00.000Z`;

export function buildSyntheticV1(file: string): void {
  fs.rmSync(file, { force: true });
  const db = new DatabaseSync(file);
  db.exec(fs.readFileSync(SCHEMA, 'utf8'));

  const user = (id: string, o: Record<string, unknown>) =>
    insert(db, 'users', {
      id,
      created: T(1),
      updated: T(1),
      password: FIXTURE_HASH,
      verified: 1,
      language: 'id',
      tokenKey: `tk-${id}`,
      avatar: 'avatar.png',
      ...o,
    });

  // faculty: one ok, one with an empty password, one whose email collides with a student
  user('lect1', { role: 'faculty', name: 'Dosen Satu', email: 'Dosen.Satu@example.test', mustChangePassword: 0, language: 'en' });
  user('lect2', { role: 'faculty', name: 'Dosen Dua', email: 'dosen.dua@example.test', password: '', mustChangePassword: 1 });
  // admin: never imported
  user('adm1', { role: 'admin', name: 'Admin Satu', email: 'admin1@example.test' });
  // students
  user('stud1', { role: 'student', name: 'Siti Aminah', email: 'siti@example.test', nim: 'S0001', mustChangePassword: 1, recoveryEmail: 'Siti.Recovery@example.test', recoveryEmailVerified: 1, language: 'de' });
  user('stud2', { role: 'student', name: 'Budi', email: 'budi@example.test', nim: 'S0002', verified: 0 });
  user('stud3', { role: 'student', name: 'Collision Mail', email: 'SITI@example.test', nim: 'S0003' }); // email collides with stud1 (case-insensitive)
  user('stud4', { role: 'student', name: 'Collision Nim', email: 'nim4@example.test', nim: 's0002' }); // NIM collides with stud2 (case-insensitive)
  user('stud5', { role: 'student', name: 'Tanpa Email', email: '', nim: 'S0005' }); // synthesized email
  user('stud6', { role: 'student', name: 'Bad Hash', email: 'badhash@example.test', nim: 'S0006', password: 'not-a-bcrypt-hash' });
  user('stud7', { role: 'student', name: 'Existing Mail', email: 'existing.v2@example.test', nim: 'S0007' }); // collides with a v2 user the test creates first
  user('weird', { role: 'tamu', name: 'Unknown Role', email: 'weird@example.test' });

  // courses
  const course = (id: string, o: Record<string, unknown>) =>
    insert(db, 'courses', { id, created: T(2), updated: T(2), ...o });
  course('crs1', {
    owner: 'lect1',
    code: 'CS101',
    title: 'Intro Computing',
    semester: 'Ganjil',
    academicYear: '2026/2027',
    credits: 3,
    lecturerName: 'Dosen Satu',
    prerequisites: 'None',
    strategies: 'Case study',
    workloadLecture: 2,
    workloadTotal: 3,
    workloadBreakdown: JSON.stringify({ a: 1 }),
    workloadNotes: 'note',
    rps: 'long rps text',
    thumbnail: 'thumb.png',
    reviewerName: 'Reviewer',
  });
  course('crs2', { owner: 'lect2', code: 'CS102', title: 'Second Course', semester: 'Genap', academicYear: '2026/2027' });
  course('crs3', { owner: 'adm1', code: 'CS103', title: 'Admin Owned' }); // lecturer not imported
  course('crs4', { owner: 'lect1', code: '', title: '' }); // no code and no title

  insert(db, 'cpl', { id: 'cpl1', course: 'crs1', code: 'CPL-1', description: 'Learn things', order: 1, created: T(2) });
  insert(db, 'cpl', { id: 'cpl2', course: 'crs1', code: 'CPL-2', description: 'Apply things', order: 2, created: T(2) });
  insert(db, 'cpmk', { id: 'cpmk1', course: 'crs1', cpl: 'cpl2', code: 'CPMK-1', description: 'Explain', order: 1, taxonomy: 2, weight: 40, criteria: 'Be right', created: T(2) });
  insert(db, 'cpmk', { id: 'cpmk2', course: 'crs1', cpl: JSON.stringify(['cpl1']), code: 'CPMK-2', description: 'Build', order: 2, taxonomy: 0, weight: 60, created: T(2) });
  insert(db, 'sub_cpmk', { id: 'sub1', course: 'crs1', cpmk: 'cpmk1', code: 'SUB-1', description: 'Define', order: 1, created: T(2) });
  insert(db, 'assessments', { id: 'as1', course: 'crs1', code: 'UTS', description: 'Midterm', weight: 40, order: 1, created: T(2) });
  insert(db, 'assessments', { id: 'as2', course: 'crs1', code: 'UAS', description: 'Final', weight: 60, order: 2, created: T(2), componentType: 'exam' });
  insert(db, 'assessments', { id: 'as3', course: 'crs1', code: 'BON', description: 'Bonus', weight: 0, bonusMax: 5, order: 3, created: T(2) });
  insert(db, 'cpl', { id: 'cplX', course: 'crs3', code: 'CPL-X', description: 'orphan of skipped course', order: 1, created: T(2) });

  // class sections
  insert(db, 'course_sections', { id: 'secA', course: 'crs1', name: 'A', academicYear: '2026/2027', semester: 'Ganjil', created: T(3) });
  insert(db, 'course_sections', { id: 'secB', course: 'crs1', name: '  Kelas   B  ', created: T(4) });
  insert(db, 'course_sections', { id: 'secBad', course: 'crs1', name: 'Kelas C/D!', created: T(5) });
  insert(db, 'course_sections', { id: 'secDup', course: 'crs1', name: 'a', created: T(6) }); // duplicate of A
  insert(db, 'course_sections', { id: 'secEmpty', course: 'crs1', name: '!!!', created: T(7) }); // becomes "---": still valid
  insert(db, 'course_sections', { id: 'secOrphan', course: 'crs3', name: 'A', created: T(8) });

  // enrollments (owner = student)
  const enr = (id: string, o: Record<string, unknown>) => insert(db, 'enrollments', { id, created: T(5), updated: T(5), ...o });
  enr('en1', { course: 'crs1', owner: 'stud1', section: 'secA' });
  enr('en2', { course: 'crs1', owner: 'stud2', section: 'secB' });
  enr('en3', { course: 'crs1', owner: 'stud5', section: '' });
  enr('en4', { course: 'crs1', owner: 'stud3', section: '' }); // student skipped (collision)
  enr('en5', { course: 'crs3', owner: 'stud1', section: '' }); // course skipped
  enr('en6', { course: 'crs2', owner: 'stud1', section: 'secA' }); // section belongs to another course
  enr('en7', { course: 'crs1', owner: 'lect1', section: '' }); // owner is a lecturer, not a student
  enr('en8', { course: 'crs1', owner: 'stud6', section: 'secDup' }); // duplicate-name section maps to A

  // not imported, counts only
  insert(db, 'course_roster', { id: 'ro1', course: 'crs1', nim: 'S0001', name: 'Siti Aminah', created: T(2) });
  insert(db, 'course_roster', { id: 'ro2', course: 'crs1', nim: 'S0002', name: 'Budi', created: T(2) });
  insert(db, 'roster_audit', { id: 'ra1', course: 'crs1', action: 'activate', nim: 'S0001', created: T(2) });
  insert(db, 'class_sessions', { id: 'cs1', course: 'crs1', created: T(2) });
  db.close();
}
