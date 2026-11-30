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

export interface FixtureOptions {
  /** Adds a same-week class_sessions row for the other class (A/B), as real v1 data has. */
  sectionVariants?: boolean;
  /** Adds live class content and activity attempts of every kind (stage 5). */
  liveContent?: boolean;
}

export function buildSyntheticV1(file: string, opts: FixtureOptions = {}): void {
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
  addStage2(db);
  addStage3(db);
  if (opts.sectionVariants) addSectionVariants(db);
  if (opts.liveContent) addStage5(db);
  db.close();
}


const J = (v: unknown) => JSON.stringify(v);
const D = (ymd: string) => `${ymd} 00:00:00.000Z`;

/** Stage 2 rows: weekly plan, assignments, submissions with a revision chain, attendance. All invented. */
function addStage2(db: DatabaseSync): void {
  // a second course owns an outcome that a session of course 1 wrongly points at
  insert(db, 'cpmk', { id: 'cpmkOther', course: 'crs2', code: 'CPMK-9', description: 'Other course', order: 1, created: T(2) });
  insert(db, 'topics', { id: 'top1', course: 'crs1', code: 'T1', description: 'Pokok bahasan satu', order: 1, created: T(2) });
  insert(db, 'topics', { id: 'top2', course: 'crs1', code: 'T2', description: 'Pokok bahasan dua', order: 2, created: T(2) });

  // ---- class_sessions (weekly plan; also the meetings attendance hangs on)
  const cs = (id: string, o: Record<string, unknown>) => insert(db, 'class_sessions', { id, course: 'crs1', created: T(3), updated: T(3), ...o });
  cs('csW1', {
    week: 1, date: D('2026-03-02'), title: 'Pertemuan 1', topic: 'Pengantar', cpls: J(['cpl1']), cpmks: J(['cpmk1', 'cpmk2']), subCpmks: J(['sub1']),
    assessments: J(['as1']), specialWeekType: '', learningIndicator: 'Indikator 1', learningMaterial: 'Bab 1', assessmentMethod: 'Kuis', assessmentWeight: 10,
    synchronousMethod: 'Tatap muka', asynchronousMethod: 'LMS', duration: '2 x 50 menit', references: 'Buku A', notes: 'catatan', section: 'secA', attendanceClosed: 1,
    completed: 1, accessDateTime: 'Senin 08.00',
  });
  cs('csW2', { week: 2, date: D('2026-03-09'), title: '', topic: '', topics: J(['top1', 'top2']), cpmks: J(['cpmk1', 'cpmkOther', 'ghost']), assessments: J(['as1', 'as2']) });
  cs('csW2dup', { week: 2, date: D('2026-03-09'), topic: 'Duplicate week' });
  cs('csW8', { week: 8, date: D('2026-04-20'), topic: 'Ujian tengah', specialWeekType: 'uts', assessments: J(['as1']) });
  cs('csW16', { week: 16, date: D('2026-06-15'), topic: 'Ujian akhir', specialWeekType: 'UAS', assessments: J(['as2']) });
  cs('csW9', { week: 9, date: 'not a date', topic: 'Minggu khusus', specialWeekType: 'Libur Nasional' });
  cs('csW0', { week: 0, date: D('2026-03-02'), topic: '', section: 'secB' }); // no week: no plan entry; second meeting on the same date
  cs('csNoDate', { week: 3, date: '', topic: 'Tanpa tanggal' });
  cs('csOther', { course: 'crs3', week: 1, date: D('2026-03-02'), topic: 'Course not imported' });
  cs('csC2', { course: 'crs2', week: 1, date: D('2026-03-03'), topic: 'Course two' });

  // ---- attachments (metadata only)
  insert(db, 'file_library', { id: 'fl1', title: 'Panduan.pdf', file: 'panduan_abc.pdf', size: 2048, created: T(2) });
  insert(db, 'course_resources', { id: 'cr1', title: 'Data latihan.csv', file: 'data_xyz.csv', created: T(2) });

  // ---- assignments. Deadlines are UTC instants; v2 stores the Asia/Jakarta (UTC+7) date and time.
  const asg = (id: string, o: Record<string, unknown>) => insert(db, 'assignments', { id, course: 'crs1', owner: 'lect1', created: T(4), updated: T(4), ...o });
  asg('asg1', {
    title: 'Tugas Satu', deadline: '2026-03-10 16:59:00.000Z', status: 'published', instructions: 'Baca bab 1.\n\n  Tulis ringkasan.  ', requirements: 'Maks 2 halaman',
    publicToken: 'pubtok1', publicEnabled: 1, attachments: J(['fl1', 'cr1', 'missingfile']), allowRevision: 1,
    taskConfig: J({ criteria: [{ id: 'k1', label: 'Isi', weight: 2 }, { id: 'k2', label: 'Bahasa', weight: 1 }] }), suggestedCriteria: J({ pending: [{ id: 's1', label: 'Ignored', weight: 1 }] }),
    aiPolicy: J({ mode: 'x' }), groupInfo: 'grup', mode: 'collaborative', assessmentWeight: 5,
  });
  asg('asg2', {
    title: 'Tugas Dua', deadline: '2026-03-10 17:00:00.000Z', status: 'draft', publicToken: 'pubtok1', assessmentGroup: 'uts',
    suggestedCriteria: J({ pending: [{ id: 's1', label: 'Argumen', weight: 3, rationale: 'Penting' }, { id: 's2', label: 'Gaya', weight: 1 }, { id: 's3', label: 'Tata bahasa', weight: 1 }] }),
  });
  asg('asg3', { title: 'Kuis Tiga', deadline: '', status: '', shape: 'quiz', instructions: '' });
  asg('asg4', { course: 'crs3', title: 'Course not imported', deadline: '2026-03-10 16:59:00.000Z', status: 'published' });
  asg('asg5', { title: '', status: 'published' });
  asg('asg6', { title: 'Esai Enam', deadline: '2026-12-31 20:30:00.000Z', status: 'closed', shape: 'writing', publicToken: 'pubtok6' });
  asg('asg7', { title: 'Final Tujuh', deadline: '2026-06-20 05:00:00.000Z', status: 'archived', assessmentGroup: 'uas', publicToken: 'pubtok7' });

  // ---- submissions (owner = student)
  const sub = (id: string, o: Record<string, unknown>) => insert(db, 'assignment_submissions', { id, created: T(6), updated: T(6), assignment: 'asg1', ...o });
  sub('sub1', { owner: 'stud1', status: 'graded', grade: 80.5, gradedAt: '2026-02-20 10:00:00.000Z', gradedBy: 'lect1', feedback: 'Bagus', content: 'first try', files: J(['a_1.pdf']), created: T(6) });
  sub('sub1b', {
    owner: 'stud1', status: 'submitted', content: 'revised text', originalSubmission: 'sub1', parentSubmission: 'sub1', revisionNumber: 1, created: T(8), updated: T(8),
    taskAnswers: J({ q1: 'x' }), files: J(['b_1.pdf', 'b_2.pdf']), revisionReflection: 'refleksi', feedback: 'carried',
  });
  sub('sub1c', { owner: 'stud1', status: 'draft', content: 'draft of next revision', originalSubmission: 'sub1', parentSubmission: 'sub1b', revisionNumber: 2, created: T(9) });
  sub('sub2', { owner: 'stud2', status: 'late', content: 'late text', link: 'https://example.test/work', created: T(7) });
  sub('sub3', { owner: 'stud5', status: 'revision', grade: 50, feedback: 'Perlu revisi', content: 'needs work', created: T(7) });
  sub('sub4', { owner: 'stud6', status: 'draft', content: 'only a draft', taskAnswers: J({ q1: 'draft' }), link: 'https://example.test/d', created: T(7) });
  sub('sub5', { owner: 'stud3', status: 'submitted', content: 'student not imported' });
  sub('sub6', { owner: 'stud1', assignment: 'asg4', status: 'submitted', content: 'assignment not imported' });
  sub('sub7', { owner: 'stud2', assignment: 'asg2', status: 'graded', grade: 91, gradedAt: '', content: 'graded without date', group: 'g1' });
  sub('sub8', { owner: 'stud1', assignment: 'asg3', status: 'mystery', content: 'unknown status' });
  sub('sub9', { owner: 'lect1', status: 'submitted', content: 'owner is a lecturer' });

  // ---- roster links and attendance
  insert(db, 'course_roster', { id: 'ro5', course: 'crs1', nim: 's0005', name: 'Tanpa Email', created: T(2) });
  insert(db, 'course_roster', { id: 'ro3', course: 'crs1', nim: 'S0003', name: 'Collision Mail', created: T(2) });
  insert(db, 'course_roster', { id: 'ro6', course: 'crs1', nim: 'S0006', name: 'Bad Hash', created: T(2) });
  // v1 has a unique index on (session, roster)
  const att = (id: string, o: Record<string, unknown>) => insert(db, 'attendance', { id, created: T(5), updated: T(5), owner: 'lect1', ...o });
  att('at1', { session: 'csW1', student: 'stud1', roster: 'ro1', status: 'present' });
  att('at1dup', { session: 'csW0', student: 'stud1', roster: 'ro1', status: 'late', updated: T(9) }); // same date, newer: wins
  att('at2', { session: 'csW1', student: '', roster: 'ro2', status: 'sick', note: 'flu' }); // resolved through the roster NIM
  att('at3', { session: 'csW1', roster: 'ro5', status: 'absent' });
  att('at4', { session: 'csW2', student: 'stud1', roster: 'ro1', status: 'excused', section: 'secA' });
  att('at5', { session: 'csW2', student: 'stud2', roster: 'ro2', status: 'foo' });
  att('at6', { session: 'csW2', student: 'stud6', roster: 'ro6', status: '' });
  att('at7', { session: 'csW2', student: 'stud3', roster: 'ro3', status: 'present' }); // student not imported
  att('at8', { session: 'csNoDate', student: 'stud1', roster: 'ro1', status: 'present' });
  att('at9', { session: 'csOther', student: 'stud1', roster: 'ro1', status: 'present' }); // course not imported
  att('at10', { session: 'csC2', student: 'stud1', roster: 'ro1', status: 'present' });
  att('at11', { session: 'csC2', student: 'stud2', roster: 'ro2', status: 'present' }); // not enrolled in course 2
  att('at12', { session: 'gone', student: 'stud1', roster: 'ro1', status: 'present' });
  att('at13', { session: 'csW2', student: '', roster: '', status: 'present' }); // no student and no roster link
}


/** Extra class_sessions rows for the other class of the same weeks (only in the section mapping tests). */
function addSectionVariants(db: DatabaseSync): void {
  const cs = (id: string, o: Record<string, unknown>) => insert(db, 'class_sessions', { id, course: 'crs1', created: T(4), updated: T(4), ...o });
  cs('csW1B', { week: 1, date: D('2026-03-03'), topic: 'Pengantar kelas B', section: 'secB' }); // same week as csW1 (class A), other date
  cs('csW8B', { week: 8, date: D('2026-04-20'), topic: 'Ujian tengah B', section: 'B' }); // same week and date as csW8, other class
  cs('csW16C', { week: 16, date: D('2026-06-15'), topic: 'Ujian akhir lagi', section: '' }); // same week, no class: a true duplicate
}


/** Stage 3 rows: gradebook components and entries, live classes. All invented. */
function addStage3(db: DatabaseSync): void {
  // ---- gradebook components (course crs1 has RPS components UTS, UAS, BON)
  const gc = (id: string, o: Record<string, unknown>) => insert(db, 'grade_components', { id, course: 'crs1', owner: 'lect1', created: T(10), updated: T(10), ...o });
  gc('gc1', { name: 'UTS', kind: 'exam', maxScore: 100, weight: 40, order: 1, status: 'published', description: 'catatan komponen', revision: 3 });
  gc('gc2', { name: 'Tugas Satu', assignment: 'asg1', kind: 'assignment', maxScore: 50, order: 2 });
  gc('gc3', { name: 'Tugas Satu revisi', assignment: 'asg1', kind: 'assignment', maxScore: 100, order: 3 }); // second component for the same assignment
  gc('gc4', { name: 'Kehadiran', sourceType: 'attendance', maxScore: 100, order: 4, attendanceLateCredit: 0.5 });
  gc('gc5', { name: '', description: '', order: 5 }); // no name
  gc('gc6', { course: 'crs3', name: 'Course not imported', order: 1 });
  gc('gc7', { name: 'Bonus', kind: 'weird', maxScore: 0, bonusMax: 5, order: 6 });
  gc('gc8', { name: 'Linked ghost', assignment: 'ghost', order: 7 });

  // ---- gradebook entries (student = owner of the grade)
  const ge = (id: string, o: Record<string, unknown>) => insert(db, 'grade_entries', { id, owner: 'lect1', created: T(11), updated: T(11), ...o });
  ge('ge1', { component: 'gc1', student: 'stud1', value: '85', source: 'manual' });
  ge('ge2', { component: 'gc1', student: 'stud2', value: J({ score: 70.5 }), note: 'catatan nilai', chapters: J({ a: 1 }) });
  ge('ge3', { component: 'gc1', student: 'stud5' }); // empty value
  ge('ge4', { component: 'gc1', student: 'stud3', value: '60' }); // student not imported
  ge('ge6', { component: 'gc2', student: 'stud1', value: '40' });
  ge('ge7', { component: 'gc4', student: 'stud1', value: J({ status: 'excused' }) });
  ge('ge8', { component: 'gc1', student: 'stud6', value: 'abc' }); // unparsable
  ge('ge9', { component: 'gc6', student: 'stud1', value: '10' }); // component not imported
  ge('ge10', { component: 'gc7', student: 'stud2', value: J({ score: 0, status: 'missing' }) });
  ge('ge11', { component: 'gcGone', student: 'stud1', value: '10' }); // component unknown
  ge('ge12', { component: 'gc1', student: 'lect1', value: '10' }); // not a student
  ge('ge13', { component: 'gc7', student: 'stud1', value: '130' }); // above the (defaulted) maximum of 100

  // ---- tables with no v2 equivalent: counted only
  insert(db, 'grade_overrides', { id: 'go1', course: 'crs1', student: 'stud1', value: 88, created: T(10) });
  insert(db, 'grade_publications', { id: 'gp1', course: 'crs1', publishedAt: T(12), created: T(12) });
  insert(db, 'grade_releases', { id: 'gr1', course: 'crs1', status: 'published', created: T(12) });

  // ---- live classes. startsAt/endsAt are UTC instants; v2 stores the Asia/Jakarta date and time.
  const sc = (id: string, o: Record<string, unknown>) => insert(db, 'scheduled_classes', { id, course: 'crs1', owner: 'lect1', created: T(3), updated: T(4), ...o });
  sc('sc1', {
    title: 'Kelas Pembuka', startsAt: '2026-03-02 02:00:00.000Z', endsAt: '2026-03-02 03:40:00.000Z', joinUntil: '2026-03-02 02:15:00.000Z', status: 'live',
    releaseResults: 1, section: 'secA', session: 'csW1', instructions: 'Bawa laptop', lateAfterMin: 10, revision: 4,
  });
  sc('sc2', { title: 'Kelas Mendatang', startsAt: '2099-01-01 02:00:00.000Z', endsAt: '2099-01-01 03:00:00.000Z', status: 'live', releaseResults: 1, section: 'b', session: 'csX2' });
  sc('sc3', { title: '', startsAt: '2026-03-09 02:00:00.000Z', endsAt: '2026-03-09 01:00:00.000Z', status: 'cancelled', section: 'A', session: 'csX3' }); // end before start
  sc('sc4', { course: 'crs3', title: 'Course not imported', startsAt: '2026-03-02 02:00:00.000Z', endsAt: '2026-03-02 03:00:00.000Z', session: 'csX4' });
  sc('sc5', { title: 'No start', startsAt: '', endsAt: '', session: 'csX5' });
  sc('sc6', { course: 'crs2', title: 'Panjang', startsAt: '2026-03-03 01:00:00.000Z', endsAt: '2026-03-03 09:00:00.000Z', status: 'weird', section: 'ZZ', session: 'csC2' });
  sc('sc7', { title: 'Future draft', startsAt: '2099-02-01 02:00:00.000Z', endsAt: '2099-02-01 03:00:00.000Z', status: 'draft', session: 'csX7' });

  const sa = (id: string, o: Record<string, unknown>) => insert(db, 'scheduled_class_activities', { id, created: T(3), updated: T(3), ...o });
  sa('sa1', { class: 'sc1', title: 'Kuis awal', minutes: 10, position: 1, kind: 'quiz', required: 1, snapshot: J({ questions: 3 }), materials: J(['m1']) });
  sa('sa2', { class: 'sc1', title: '', minutes: 0, position: 2 });
  sa('sa3', { class: 'gone', title: 'Verwaist', position: 1 });
  sa('sa4', { class: 'sc4', title: 'Course not imported', position: 1 });

  const sp = (id: string, o: Record<string, unknown>) => insert(db, 'scheduled_class_participants', { id, created: T(5), updated: T(5), ...o });
  sp('sp1', { class: 'sc1', student: 'stud1', roster: 'ro1', checkedInAt: '2026-03-02 02:05:00.000Z', lastSeenAt: '2026-03-02 03:30:00.000Z' });
  sp('sp2', { class: 'sc1', student: '', roster: 'ro2', checkedInAt: '2026-03-02 02:06:00.000Z', lastSeenAt: '' }); // through the roster NIM
  sp('sp3', { class: 'sc3', student: 'stud1', checkedInAt: '2026-03-09 02:10:00.000Z' });
  sp('sp3b', { class: 'sc3', student: '', roster: 'ro1', checkedInAt: '2026-03-09 02:05:00.000Z' }); // same student through the roster, earlier: wins
  sp('sp4', { class: 'sc1', student: 'stud5', roster: 'ro5', checkedInAt: '' }); // never checked in
  sp('sp6', { class: 'sc1', student: 'stud3', roster: 'ro3', checkedInAt: '2026-03-02 02:05:00.000Z' }); // student not imported
  sp('sp7', { class: 'sc4', student: 'stud1', checkedInAt: '2026-03-02 02:05:00.000Z' }); // class not imported
  sp('sp8', { class: 'sc6', student: 'stud2', checkedInAt: '2026-03-03 01:05:00.000Z' }); // not enrolled in course 2
  sp('sp9', { class: 'sc2', student: '', roster: '', checkedInAt: '2026-03-02 02:05:00.000Z' }); // unresolved

  // ---- live class data with no clean v2 shape: counted only
  insert(db, 'scheduled_activity_attempts', { id: 'saa1', class: 'sc1', activity: 'sa1', student: 'stud1', score: 2, answers: J({ q1: 'a' }), created: T(5) });
  insert(db, 'scheduled_assessments', { id: 'sas1', class: 'sc1', activity: 'sa1', student: 'stud1', points: 2, created: T(5) });
  insert(db, 'scheduled_class_events', { id: 'sce1', class: 'sc1', action: 'start', created: T(5) });
  insert(db, 'scheduled_grading_settings', { id: 'sgs1', class: 'sc1', activity: 'sa1', created: T(5) });
}


export const FILE_COLLECTIONS = { library: 'pbc_synthlib', submissions: 'pbc_synthsub' } as const;

export interface SyntheticFiles {
  /** Bytes of the fake files by "<recordId>/<fileName>". */
  content: Map<string, Buffer>;
  /** A file outside the storage root that a symlink inside it points at. */
  outsideFile: string;
  outsideContent: Buffer;
}

/**
 * Adds stage 4 data to a synthetic snapshot and writes a matching PocketBase-style storage tree
 * (<root>/<collectionId>/<recordId>/<file>) with tiny fake files. Everything is invented.
 * `withCollections: false` leaves `_collections` empty so the importer has to scan the directories.
 */
export function addSyntheticFiles(snapshot: string, root: string, opts: { withCollections?: boolean } = {}): SyntheticFiles {
  const db = new DatabaseSync(snapshot);
  const content = new Map<string, Buffer>();
  const put = (coll: string, rec: string, name: string, data: Buffer | number): void => {
    const dir = path.join(root, coll, rec);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name);
    if (typeof data === 'number') {
      fs.closeSync(fs.openSync(file, 'w'));
      fs.truncateSync(file, data); // sparse: no disk used
    } else {
      fs.writeFileSync(file, data);
      content.set(`${rec}/${name}`, data);
    }
  };
  if (opts.withCollections !== false) {
    insert(db, '_collections', { id: FILE_COLLECTIONS.library, name: 'file_library' });
    insert(db, '_collections', { id: FILE_COLLECTIONS.submissions, name: 'assignment_submissions' });
  }
  const L = FILE_COLLECTIONS.library;
  const S = FILE_COLLECTIONS.submissions;
  const lib = (id: string, o: Record<string, unknown>) => insert(db, 'file_library', { id, owner: 'lect1', created: T(2), updated: T(3), ...o });

  // fl1 already exists in the base fixture (metadata only); give it a course and a blob
  db.prepare("UPDATE file_library SET course = ?, description = 'long text' WHERE id = 'fl1'").run(J(['crs1']));
  put(L, 'fl1', 'panduan_abc.pdf', Buffer.from('%PDF-1.4 synthetic guide'));
  lib('flMulti', { title: 'Slides minggu satu', file: 'slides_1234567890.pptx', size: 9, course: J(['crs1', 'crs2']) }); // two courses, title has no extension
  put(L, 'flMulti', 'slides_1234567890.pptx', Buffer.from('PK slides!!'));
  lib('flText', { title: 'Catatan.txt', file: 'catatan_abcdefghij.txt', course: J(['crs1']), status: 'archived' });
  put(L, 'flText', 'catatan_abcdefghij.txt', Buffer.from('catatan sintetis'));
  lib('flMissing', { title: 'Hilang.pdf', file: 'hilang_aaaaaaaaaa.pdf', course: J(['crs1']) }); // blob not on disk
  lib('flTrav1', { title: 'Evil one', file: '../../outside.pdf', course: J(['crs1']) });
  lib('flTrav2', { title: 'Evil two', file: 'a/b.pdf', course: J(['crs1']) });
  lib('fl..bad', { title: 'Evil id', file: 'ok.pdf', course: J(['crs1']) });
  lib('flBig', { title: 'Besar.pdf', file: 'besar_aaaaaaaaaa.pdf', course: J(['crs1']) });
  put(L, 'flBig', 'besar_aaaaaaaaaa.pdf', 10 * 1024 * 1024 + 1);
  lib('flExe', { title: 'Tool.exe', file: 'tool_aaaaaaaaaa.exe', course: J(['crs1']) });
  put(L, 'flExe', 'tool_aaaaaaaaaa.exe', Buffer.from('MZ'));
  lib('flEmpty', { title: 'Kosong.pdf', file: 'kosong_aaaaaaaaaa.pdf', course: J(['crs1']) });
  put(L, 'flEmpty', 'kosong_aaaaaaaaaa.pdf', Buffer.alloc(0));
  lib('flNoCourse', { title: 'Tanpa kelas.pdf', file: 'x_aaaaaaaaaa.pdf', course: '[]' });
  lib('flGhostCourse', { title: 'Kelas hantu.pdf', file: 'y_aaaaaaaaaa.pdf', course: J(['crsX']) });
  lib('flNoFile', { title: 'Tanpa berkas', file: '', course: J(['crs1']) });
  lib('flLink', { title: 'Tautan.pdf', file: 'tautan_aaaaaaaaaa.pdf', course: J(['crs1']) });
  const outsideFile = path.join(path.dirname(root), `outside-${path.basename(root)}.pdf`);
  const outsideContent = Buffer.from('SECRET outside the storage root');
  fs.writeFileSync(outsideFile, outsideContent);
  fs.mkdirSync(path.join(root, L, 'flLink'), { recursive: true });
  fs.symlinkSync(outsideFile, path.join(root, L, 'flLink', 'tautan_aaaaaaaaaa.pdf'));

  // submissions: sub1 -> sub1b is the latest handed-in row (two files); sub1 is an earlier revision with a file
  put(S, 'sub1', 'a_1.pdf', Buffer.from('%PDF earlier revision'));
  put(S, 'sub1b', 'b_1.pdf', Buffer.from('%PDF latest revision, first file'));
  put(S, 'sub1b', 'b_2.pdf', Buffer.from('%PDF latest revision, second file'));
  db.prepare("UPDATE assignment_submissions SET files = ? WHERE id = 'sub7'").run(J(['esai_abcdefghij.txt']));
  put(S, 'sub7', 'esai_abcdefghij.txt', Buffer.from('Isi esai sintetis'));
  db.prepare("UPDATE assignment_submissions SET files = ? WHERE id = 'sub3'").run(J(['lenyap_aaaaaaaaaa.pdf'])); // blob not on disk
  db.prepare("UPDATE assignment_submissions SET files = ? WHERE id = 'sub1c'").run(J(['draft_aaaaaaaaaa.pdf'])); // draft after the latest handed-in row
  db.prepare("UPDATE assignment_submissions SET files = ? WHERE id = 'sub5'").run(J(['siswa_aaaaaaaaaa.pdf'])); // student not imported
  db.prepare("UPDATE assignment_submissions SET files = ? WHERE id = 'sub2'").run(J(['../../outside.pdf'])); // path traversal
  db.close();
  return { content, outsideFile, outsideContent };
}


/**
 * Stage 5 rows: live classes with activities of every kind (quiz, worksheet assignment, plain assignment, material with a
 * lesson, exit ticket, ungraded assignment, unknown kind) and activity attempts of every answer shape. All invented.
 * Class sc10 has points to score; sc11 only unscored activities.
 */
function addStage5(db: DatabaseSync): void {
  const sc = (id: string, o: Record<string, unknown>) => insert(db, 'scheduled_classes', { id, course: 'crs1', owner: 'lect1', created: T(3), updated: T(4), status: 'completed', section: 'secA', ...o });
  sc('sc10', { title: 'Kelas Konten', startsAt: '2026-03-16 02:00:00.000Z', endsAt: '2026-03-16 03:40:00.000Z', joinUntil: '2026-03-16 02:15:00.000Z', session: 'csS10' });
  sc('sc11', { title: 'Kelas Tanpa Nilai', startsAt: '2026-03-23 02:00:00.000Z', endsAt: '2026-03-23 03:40:00.000Z', joinUntil: '2026-03-23 02:15:00.000Z', session: 'csS11' });
  sc('sc12', { title: 'Kelas Kosong', startsAt: '2026-03-30 02:00:00.000Z', endsAt: '2026-03-30 03:40:00.000Z', joinUntil: '2026-03-30 02:15:00.000Z', session: 'csS12' }); // no activities

  const sa = (id: string, o: Record<string, unknown>) => insert(db, 'scheduled_class_activities', { id, created: T(3), updated: T(3), class: 'sc10', ...o });
  sa('aQuiz', {
    title: 'Kuis Sepuluh', minutes: 10, position: 1, kind: 'quiz', required: 1, cpmks: J(['cpmk1']), materials: J(['fl1']),
    snapshot: J({
      content: 'Teks pengantar kuis',
      questions: [
        { id: 'q1', text: 'Frage eins?', options: ['Eins A', 'Eins B', 'Eins C'], correctIndex: 1, points: 2, explanation: 'Weil B', sourceId: 'fl1', sourceQuote: 'kutipan' },
        { id: 'q2', text: 'Frage zwei?', options: ['Zwei A', 'Zwei B'], correctIndex: 0, points: 1 },
        { id: 'q3', text: 'Frage drei ohne Optionen', options: [], correctIndex: 0, points: 1 },
      ],
    }),
  });
  sa('aWs', {
    title: 'Lembar Kerja', minutes: 15, position: 2, kind: 'assignment', required: 1, materials: J(['fl1']),
    snapshot: J({
      content: 'Teks lembar kerja',
      sources: [{ id: 'fl1', title: 'Panduan', access: 'course', filename: 'panduan.pdf', version: 1 }, { id: 'flMissing', title: 'Hilang', filename: 'x.pdf' }],
      worksheet: {
        items: [
          { id: 'i1', prompt: 'Wähle die richtige Form', type: 'select', options: ['der', 'die', 'das'], translation: 'Pilih bentuk yang benar' },
          { id: 'i2', prompt: 'Schreibe einen Satz', type: 'text' },
          { id: 'i3', prompt: 'Pilihan tanpa opsi', type: 'select' },
          { id: 'i4', prompt: 'Mit Bild', type: 'select', options: ['p', 'q'], image: 'fl1' }, // image = an imported library file
          { id: 'i5', prompt: 'Einzelne Buchstaben', type: 'select', options: ['A', 'B', 'C'] }, // answered with the option text "C"
          { id: 'i6', prompt: 'Getrimmt und Gross-/Kleinschreibung', type: 'select', options: ['Ja', 'Nein'] },
          { id: 'i7', prompt: 'Buchstabe ausserhalb', type: 'select', options: ['rot', 'blau'] },
          { id: 'i8', prompt: 'Buchstabe als Rueckfall', type: 'select', options: ['rot', 'blau'] },
          { id: 'i9', prompt: 'Kein Treffer', type: 'select', options: ['eins', 'zwei'], image: 'flMissing' }, // image file was not imported
          { id: 'i10', prompt: 'Freitext mit Referenz', type: 'text' },
        ],
        // v1 answer key: exact (accepted values, points) and reference entries
        answerKey: {
          version: 1,
          items: {
            i1: { mode: 'exact', accepted: ['die'], points: 2 },
            i2: { mode: 'exact', accepted: ['Mein Satz', 'Mein Satz!'], points: 3 }, // text, two accepted values
            i3: { mode: 'exact', accepted: ['freie Antwort'], points: 1 }, // select without options -> short_answer
            i5: { mode: 'exact', accepted: ['B', 'C'], points: 2 }, // two options accepted
            i6: { mode: 'exact', accepted: ['nein.'], points: 1 }, // trailing dot is normalised away
            i7: { mode: 'exact', accepted: ['gelb'], points: 1 }, // matches no option
            i8: { mode: 'reference', modelAnswer: 'Nicht moeglich', rubric: 'Bei Auswahl ignoriert' }, // reference on a select item
            i10: { mode: 'reference', modelAnswer: 'Beispielantwort', rubric: 'Kriterien beachten' },
            ghost: { mode: 'exact', accepted: ['x'], points: 1 }, // no such item
          },
        },
      },
    }),
  });
  sa('aPlain', { title: 'Tugas Menulis', minutes: 20, position: 3, kind: 'assignment', snapshot: J({ content: 'Tulis satu paragraf' }) });
  sa('aMat', {
    title: 'Materi Pelajaran', minutes: 12, position: 4, kind: 'material', materials: J(['fl1']),
    snapshot: J({
      content: 'Isi materi dari dosen',
      url: 'https://example.test/sumber',
      lesson: {
        goal: { de: 'Ziel der Stunde', id: 'Tujuan pelajaran' },
        note: { de: 'Eine Notiz', id: 'Sebuah catatan' },
        steps: [{ de: 'Erster Schritt', id: 'Langkah pertama' }, { de: 'Nur Deutsch', id: '' }],
        scenes: [
          {
            kind: 'dialog', title: { de: 'Szene eins', id: 'Adegan satu' }, intro: { de: 'Einleitung', id: 'Pengantar' },
            cards: [{ label: 'A', text: 'Hallo!', tone: 'blue' }, { label: 'B', text: 'Tschüss', tone: '' }],
            sentence: { roles: ['a'], translation: 'Halo', words: ['Hallo'] },
          },
        ],
        videos: [
          { id: 'v1', src: 'https://example.test/video.mp4', poster: 'p.png', duration: '2:00', title: { de: 'Ein Video', id: 'Sebuah video' } },
          { id: 'v2', src: '/videos/relative.mp4', title: { de: 'Relatives Video', id: 'Video relatif' } },
          { id: 'v3', src: '/media/lessons/v3/v3.mp4', poster: '/media/lessons/v3/v3.jpg', title: { de: 'Lokales Video', id: 'Video lokal' } },
          { id: 'v4', src: '/media/lessons/../secret.mp4', title: { de: 'Bad path', id: 'Bad path' } },
        ],
        videoNote: { de: 'Hinweis', id: 'Catatan video' },
        source: { sourceLabel: 'Buku', sourceMaterialId: 'fl1', sourcePage: 3 },
      },
      _beforeLessonVideos: { steps: [{ de: 'x', id: 'y' }] },
    }),
  });
  sa('aExit', { title: 'Tiket Keluar', minutes: 5, position: 5, kind: 'exit_ticket', snapshot: J({ content: 'Apa yang kamu pelajari?', worksheet: {
    items: [{ id: 'e1', prompt: 'Eine Frage', type: 'text' }],
    blocks: [
      { id: 'b1', type: 'instructions', title: { de: 'Hinweis', id: 'Petunjuk' }, body: { de: 'Lies zuerst', id: 'Baca dulu' } },
      { id: 'b2', type: 'writing', itemId: 'e1', responseLength: 'short', prompt: { de: 'Schreibe', id: 'Tulis' } },
    ],
  } }) });
  sa('aUng', {
    title: 'Tugas Tanpa Nilai', minutes: 5, position: 6, kind: 'assignment',
    snapshot: J({
      content: 'Latihan bebas',
      worksheet: {
        items: [{ id: 'u1', prompt: 'Frei', type: 'text' }],
        answerKey: { version: 1, items: { u1: { mode: 'exact', accepted: ['x'], points: 1 } } },
        blocks: [{ id: 'g1', type: 'gap', segments: [{ type: 'text', text: { de: 'Satz' } }, { type: 'gap', itemId: 'u1' }] }], // not a plain text block: dropped
      },
    }),
  });
  sa('aUnk', { title: 'Kegiatan Aneh', minutes: 0, position: 7, kind: '', snapshot: J({}) });
  sa('bMat', { class: 'sc11', title: 'Materi Dua', minutes: 8, position: 1, kind: 'material', snapshot: J({ content: 'Hanya materi' }) });
  sa('bExit', { class: 'sc11', title: 'Tiket Dua', minutes: 4, position: 2, kind: 'exit_ticket', snapshot: J({ content: 'Refleksi singkat' }) });

  // grading modes: aUng is explicitly ungraded; aPlain is graded by points
  insert(db, 'scheduled_grading_settings', { id: 'sgs10a', class: 'sc10', activity: 'aUng', mode: 'ungraded', created: T(5) });
  insert(db, 'scheduled_grading_settings', { id: 'sgs10b', class: 'sc10', activity: 'aPlain', mode: 'points', maxPoints: 10, created: T(5) });

  // check-ins: stud1, stud2 and stud5 checked in; stud6 did not
  const sp = (id: string, o: Record<string, unknown>) => insert(db, 'scheduled_class_participants', { id, created: T(5), updated: T(5), ...o });
  sp('sp10a', { class: 'sc10', student: 'stud1', roster: 'ro1', checkedInAt: '2026-03-16 02:05:00.000Z', lastSeenAt: '2026-03-16 02:30:00.000Z' });
  sp('sp10b', { class: 'sc10', student: 'stud2', roster: 'ro2', checkedInAt: '2026-03-16 02:06:00.000Z', lastSeenAt: '' });
  sp('sp10c', { class: 'sc10', student: 'stud5', roster: 'ro5', checkedInAt: '2026-03-16 02:07:00.000Z', lastSeenAt: '' });
  sp('sp11a', { class: 'sc11', student: 'stud1', roster: 'ro1', checkedInAt: '2026-03-23 02:05:00.000Z', lastSeenAt: '' });

  const at = (id: string, o: Record<string, unknown>) =>
    insert(db, 'scheduled_activity_attempts', { id, class: 'sc10', created: T(6), updated: '2026-03-16 03:30:00.000Z', status: 'submitted', complete: 1, revision: 1, ...o });
  // stud1: every answer shape
  at('t1quiz', { activity: 'aQuiz', student: 'stud1', answers: J({ q0: 1, q1: 1, q2: 0, q5: 0 }), score: 66.67, revision: 3, finalizedAt: '2026-03-16 03:00:00.000Z', savedAt: '2026-03-16 02:59:00.000Z' });
  at('t1ws', { activity: 'aWs', student: 'stud1', answers: J({ responses: { i1: 'die', i2: 'Mein Satz', i3: 'freie Antwort', i4: 'e', i5: 'C', i6: '  nein ', i7: 'c', i8: 'b', i9: 'other', zz: 'a' }, text: 'tidak punya elemen' }), score: 83.33, revision: 2, finalizedAt: '2026-03-16 03:10:00.000Z' });
  at('t1plain', { activity: 'aPlain', student: 'stud1', answers: J({ acknowledged: false, text: 'Paragraf saya' }), score: 90, finalizedAt: '2026-03-16 03:20:00.000Z' });
  at('t1mat', { activity: 'aMat', student: 'stud1', answers: J({ acknowledged: true, text: 'catatan siswa' }), score: 0, finalizedAt: '2026-03-16 02:40:00.000Z' });
  at('t1exit', { activity: 'aExit', student: 'stud1', answers: J({ responses: { e1: 'Eine Antwort' }, text: 'Refleksi saya' }), score: 0, finalizedAt: '2026-03-16 03:25:00.000Z' });
  at('t1ung', { activity: 'aUng', student: 'stud1', answers: J({ responses: { u1: 'x' }, text: 'bebas' }), score: 50, finalizedAt: '2026-03-16 03:26:00.000Z' });
  // stud2: expired, incomplete, bad json
  at('t2quiz', { activity: 'aQuiz', student: 'stud2', answers: J({ q0: 0, q1: 7 }), score: 100, status: 'expired', complete: 0, finalizedAt: '', savedAt: '2026-03-16 02:50:00.000Z', revision: 5 });
  at('t2plain', { activity: 'aPlain', student: 'stud2', answers: J({ text: '' }), score: 0, status: 'expired', complete: 0, finalizedAt: '' });
  at('t2unk', { activity: 'aUnk', student: 'stud2', answers: J({ text: 'tanpa elemen' }), score: 0, status: 'expired', complete: 0, finalizedAt: '' });
  at('t2mat', { activity: 'aMat', student: 'stud2', answers: 'not-json', score: 0, status: 'expired', complete: 0, finalizedAt: '' });
  // stud5: nothing scored except a percent above 100
  at('t5exit', { activity: 'aExit', student: 'stud5', answers: J({ text: 'Hanya refleksi' }), score: 0, finalizedAt: '2026-03-16 02:55:00.000Z' });
  at('t5plain', { activity: 'aPlain', student: 'stud5', answers: J({ text: 'x' }), score: 130, finalizedAt: '2026-03-16 03:05:00.000Z' });
  at('t5ws', { activity: 'aWs', student: 'stud5', answers: J({ responses: { i1: 'die' } }), score: 130, finalizedAt: '2026-03-16 03:06:00.000Z' });
  // not imported / not checked in / unknown activity or class
  at('t6quiz', { activity: 'aQuiz', student: 'stud6', answers: J({ q0: 0 }), score: 100, finalizedAt: '2026-03-16 03:00:00.000Z' });
  at('t3quiz', { activity: 'aQuiz', student: 'stud3', answers: J({ q0: 0 }), score: 100, finalizedAt: '2026-03-16 03:00:00.000Z' });
  at('tGhostAct', { activity: 'ghostAct', student: 'stud1', answers: J({}), score: 0 });
  at('tGhostClass', { class: 'ghostClass', activity: 'ghostAct2', student: 'stud1', answers: J({}), score: 0 });
  at('tNoStudent', { activity: 'aQuiz', student: '', answers: J({}), score: 0 });
  // sc11: material and exit ticket only, nothing to score
  at('t11mat', { class: 'sc11', activity: 'bMat', student: 'stud1', answers: J({ acknowledged: true, text: '' }), score: 0, finalizedAt: '2026-03-23 03:00:00.000Z' });
}
