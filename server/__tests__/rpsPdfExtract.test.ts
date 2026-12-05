import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatExtractedRpsSummaryMarkdown,
  normalizeArabicIndicDigits,
  normalizeExtractedDate,
  sanitizeExtractedCourseRpsPayload,
} from '../rpsPdfExtract.ts';
import { executeLecturerAction } from '../ai/lecturerAgent.ts';
import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import * as schema from '../db/schema.ts';
import * as coursesRepo from '../repositories/coursesRepo.ts';
import * as supportRepo from '../repositories/supportRepo.ts';

function buildSchreibenA2RawFixture(): Record<string, unknown> {
  return {
    code: 'JR246',
    title: 'SCHREIBEN A2',
    curriculumSemester: 2,
    credits: 4,
    cplOutcomes: [
      { code: 'CPL-1', description: 'Menunjukkan sikap bertanggung jawab atas pekerjaan di bidang keahliannya.' },
      { code: 'CPL-2', description: 'Mampu berkomunikasi dalam bahasa Jerman setara tingkat A2.' },
    ],
    cpmkOutcomes: [
      {
        code: 'CPMK-1',
        cplCode: 'CPL-1',
        description: 'Mampu menulis kalimat sederhana dan majemuk bahasa Jerman tingkat A2.',
        taxonomy: 3,
        weight: 10,
        criteria: 'Ketepatan tata bahasa, ejaan, dan koherensi kalimat.',
      },
      {
        code: 'CPMK-8',
        cplCode: 'CPL-2',
        description: 'Mampu berkolaborasi menulis dan merevisi teks berbasis kasus tingkat A2.',
        taxonomy: 6,
        weight: 50,
        criteria: 'Kualitas revisi teks, struktur argumen, dan kontribusi kelompok.',
      },
      {
        code: 'CPMK-X',
        cplCode: 'CPL-UNKNOWN',
        description: 'CPMK with unknown CPL code should be safely cleared.',
        taxonomy: 2,
        weight: 5,
      },
    ],
    subCpmkOutcomes: [
      { code: '1.1', cpmkCode: 'CPMK-1', description: 'Menulis paragraf perkenalan dan rutinitas.' },
      { code: '8.1', cpmkCode: 'CPMK-8', description: 'Menyusun dan merevisi teks kolaboratif berbasis kasus.' },
    ],
    sections: [
      {
        week: 1,
        title: 'Pertemuan ١: Pengantar Schreiben A2',
        topic: 'Struktur kalimat A2 & ejaan',
        specialWeek: 'normal',
        date: '11-02-2026 08:40',
        subCpmkCodes: ['1.1'],
        details: {
          learningMaterial: 'Pertemuan ١ — Orientasi & kalimat dasar A2',
          duration: '3,2 jam',
          synchronousMethod: 'Diskusi kelas & latihan terpandu',
          asynchronousMethod: 'Latihan menulis mandiri di LMS',
          assessmentMethod: 'Portofolio',
          assessmentWeight: 5,
          references: '1, 2',
        },
      },
      {
        week: 8,
        title: 'Ujian Tengah Semester (UTS)',
        topic: 'Evaluasi menulis A2 tengah semester',
        specialWeek: 'uts',
        date: '08-04-2026 08:40',
        cpmkCodes: ['CPMK-1'],
        assessmentCodes: ['UTS'],
        details: {
          assessmentMethod: 'UTS',
          assessmentWeight: 15,
        },
      },
      {
        week: 16,
        title: 'Ujian Akhir Semester (UAS)',
        topic: 'Evaluasi menulis A2 akhir semester',
        specialWeek: 'uas',
        date: '03-06-2026 08:40',
        cpmkCodes: ['CPMK-8'],
        assessmentCodes: ['UAS'],
        details: {
          assessmentMethod: 'UAS',
          assessmentWeight: 15,
        },
      },
    ],
    assessmentComponents: [
      { code: 'UTS', title: 'Ujian Tengah Semester', kind: 'component', componentType: 'UTS', weight: 15 },
      { code: 'UAS', title: 'Ujian Akhir Semester', kind: 'component', componentType: 'UAS', weight: 15 },
      {
        code: 'TASK-1',
        title: 'Kolaborasi dalam Menulis dan Merevisi Teks Berbasis Kasus pada Level A2',
        kind: 'task',
        componentType: 'Tugas Kolaboratif',
        weight: 50,
        subCpmkCodes: ['8.1'],
        details: {
          method: 'Case Method',
          subCpmkNote: 'Sub-CPMK 8.1',
          description: 'Mahasiswa bekerja dalam kelompok untuk menulis dan merevisi teks A2.',
          steps: '1. Analisis kasus\n2. Draf awal\n3. Peer review\n4. Revisi\n5. Finalisasi',
          outputs: 'Draf awal, catatan revisi, teks final A2',
          indicators: 'Isi (30%), Tata bahasa (30%), Kosakata (20%), Kolaborasi (20%)',
          schedule: 'hari ke-63-83',
        },
      },
    ],
    courseDetails: {
      credits: 4,
      prerequisites: 'Telah mengikuti mata kuliah Schreiben A1',
      courseGroup: 'Pengembangan Keahlian Program Studi (PKPS)',
      publishedAt: '2026-03-10 14:33:23',
      description: 'Mata kuliah ini melatih keterampilan menulis bahasa Jerman tingkat A2.',
      strategies: 'Case Method',
      reviewerName: 'Pepen Permana, S.Pd., M.Pd.',
      approverName: 'Irma Permatawati, M.Pd.',
      workload: {
        total: 180,
        ideal: 180,
        breakdown: 'Pembelajaran 4940 menit (82.3 jam) + Penilaian 5860 menit (97.7 jam) = 10800 menit (180 jam)',
      },
    },
  };
}

describe('RPS PDF extraction sanitizer', () => {
  it('normalizes Arabic-Indic digits and DD-MM-YYYY timestamps cleanly', () => {
    assert.equal(normalizeArabicIndicDigits('Pertemuan ١٢ — Bab ٣'), 'Pertemuan 12 — Bab 3');
    assert.equal(normalizeExtractedDate('08-04-2026 08:40'), '2026-04-08');
    assert.equal(normalizeExtractedDate('03/06/2026'), '2026-06-03');
    assert.equal(normalizeExtractedDate('2026-03-10 14:33:23'), '2026-03-10');
    assert.equal(normalizeExtractedDate('not-a-date'), undefined);
  });

  it('sanitizes UPI JR246 Schreiben A2 RPS payload and repairs cross-references', () => {
    const { payload, warnings } = sanitizeExtractedCourseRpsPayload(
      buildSchreibenA2RawFixture(),
      'Dokumen RPS_JR246_SCHREIBEN A2_20261115.pdf'
    );

    assert.equal(payload.code, 'JR246');
    assert.equal(payload.title, 'SCHREIBEN A2');
    assert.equal(payload.curriculumSemester, 2);
    assert.equal(payload.credits, 4);
    assert.equal(payload.plan.cplOutcomes.length, 2);
    assert.equal(payload.plan.cpmkOutcomes.length, 3);
    assert.equal(payload.plan.subCpmkOutcomes.length, 2);
    assert.equal(payload.plan.sections.length, 3);
    assert.equal(payload.plan.assessmentComponents.length, 3);

    // Unknown CPL on CPMK-X safely cleared
    const cpmkX = payload.plan.cpmkOutcomes.find((c) => c.code === 'CPMK-X');
    assert.equal(cpmkX?.cplCode, '');

    // Arabic-Indic digit normalized in week 1 title and learningMaterial
    const w1 = payload.plan.sections[0];
    assert.equal(w1.title, 'Pertemuan 1: Pengantar Schreiben A2');
    assert.equal(w1.date, '2026-02-11');
    assert.deepEqual(w1.cpmkCodes, ['CPMK-1']); // inferred from subCpmkCode 1.1
    assert.equal(w1.details?.learningMaterial, 'Pertemuan 1 — Orientasi & kalimat dasar A2');

    // UTS & UAS special weeks and dates preserved
    const w8 = payload.plan.sections[1];
    assert.equal(w8.specialWeek, 'uts');
    assert.equal(w8.date, '2026-04-08');
    const w16 = payload.plan.sections[2];
    assert.equal(w16.specialWeek, 'uas');
    assert.equal(w16.date, '2026-06-03');

    // CPMK linkedSectionIds auto-populated from sections
    const cpmk1 = payload.plan.cpmkOutcomes.find((c) => c.code === 'CPMK-1');
    assert.ok(cpmk1?.linkedSectionIds.includes('sec-rps-w1'));
    assert.ok(cpmk1?.linkedSectionIds.includes('sec-rps-w8'));

    // Collaborative task & workload preserved
    const task = payload.plan.assessmentComponents.find((a) => a.kind === 'task');
    assert.equal(task?.weight, 50);
    assert.equal(task?.details?.method, 'Case Method');
    assert.equal(payload.plan.courseDetails.workload?.total, 180);

    // Markdown summary includes key highlights
    const summary = formatExtractedRpsSummaryMarkdown(payload, warnings);
    assert.match(summary, /JR246/);
    assert.match(summary, /SCHREIBEN A2/);
    assert.match(summary, /UTS Minggu 8/);
    assert.match(summary, /UAS Minggu 16/);
  });
});

describe('executeLecturerAction create_course_with_rps persistence', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.PGLITE_DATA_DIR = 'memory://';
    delete process.env.DATABASE_URL;
    await runMigrations();
    const db = getDb();
    await db.insert(schema.users).values({
      id: 'rps-pdf-lec-1',
      role: 'dosen',
      name: 'Irma Permatawati, M.Pd.',
      email: 'irma-rps-test@example.test',
      initials: 'IP',
    });
  });

  after(async () => {
    await closeDatabase();
  });

  it('creates a new course and persists the complete mapped RPS plan and chat thread', async () => {
    const lecturer = { id: 'rps-pdf-lec-1', name: 'Irma Permatawati, M.Pd.' };

    const { payload } = sanitizeExtractedCourseRpsPayload(
      buildSchreibenA2RawFixture(),
      'Dokumen RPS_JR246_SCHREIBEN A2_20261115.pdf'
    );

    const result = await executeLecturerAction({
      lecturer: { id: lecturer.id, name: lecturer.name },
      courseId: '',
      actionType: 'create_course_with_rps',
      payload,
    });

    assert.equal(result.ok, true);
    assert.equal(result.actionType, 'create_course_with_rps');
    assert.equal(result.entityKind, 'course');
    assert.equal(result.courseId, result.createdId);
    assert.equal(result.title, 'JR246 · SCHREIBEN A2');

    const savedRow = await coursesRepo.findCourseRowById(result.courseId);
    assert.ok(savedRow, 'Course row should exist in database');
    assert.equal(savedRow.code, 'JR246');
    assert.equal(savedRow.title, 'SCHREIBEN A2');
    assert.equal(savedRow.lecturerId, lecturer.id);
    assert.equal(savedRow.curriculumSemester, 2);

    const mapped = coursesRepo.mapCourseRow(savedRow, 0);
    assert.equal(mapped.cplOutcomes.length, 2);
    assert.equal(mapped.cpmkOutcomes.length, 3);
    assert.equal(mapped.subCpmkOutcomes?.length, 2);
    assert.equal(mapped.sections.length, 3);
    assert.equal(mapped.assessmentComponents?.length, 3);
    assert.equal(mapped.courseDetails?.credits, 4);
    assert.equal(mapped.courseDetails?.workload?.total, 180);

    const chatThread = await supportRepo.findChatThreadById(`chat-course-${result.courseId}`);
    assert.ok(chatThread, 'Course chat thread should be created');
  });
});
