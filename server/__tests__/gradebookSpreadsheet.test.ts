import test from 'node:test';
import assert from 'node:assert/strict';
import type { CourseGradebookLedger, ResolvedGradebookColumn, ResolvedStudentRow } from '../../src/shared/gradebook';
import {
  buildExportFilename,
  buildGradebookExportModel,
  buildInitialColumnMappings,
  computeGradebookImportPlan,
  detectIdentifierColumns,
  formatExportModelAsCsv,
  formatSkippedImportReportCsv,
  normalizeRawMatrix,
  parseCsvToMatrix,
  parseImportedScoreCell,
  sanitizeSpreadsheetText,
} from '../../src/shared/gradebookSpreadsheet';
import type { FinalGradeOverrideRecord } from '../../src/shared/penilaianWorkspace';

function makeFixtureLedger(): CourseGradebookLedger {
  const colManual: ResolvedGradebookColumn = {
    id: 'col-uts',
    persistedId: 'col-uts',
    courseId: 'c-1',
    title: 'UTS',
    kind: 'exam',
    sourceType: 'manual',
    sourceId: null,
    componentCode: null,
    maxPoints: 100,
    weight: 40,
    bonusMax: 0,
    attendanceCredit: 0,
    sortOrder: 0,
    published: true,
    locked: false,
    includeInTotal: true,
    dueDate: null,
    sectionId: null,
    activeSectionIds: null,
    unreleasedCount: 0,
  };
  const colAssign: ResolvedGradebookColumn = {
    id: 'col-tugas-1',
    persistedId: 'col-tugas-1',
    courseId: 'c-1',
    title: 'Tugas 1',
    kind: 'assignment',
    sourceType: 'assignment',
    sourceId: 'a-1',
    componentCode: null,
    maxPoints: 100,
    weight: 60,
    bonusMax: 0,
    attendanceCredit: 0,
    sortOrder: 1,
    published: true,
    locked: false,
    includeInTotal: true,
    dueDate: null,
    sectionId: null,
    activeSectionIds: null,
    unreleasedCount: 0,
  };

  const makeCell = (
    columnId: string,
    studentId: string,
    score: number | null
  ): ResolvedStudentRow['cellsByColumnId'][string] => ({
    columnId,
    studentId,
    score,
    sourceScore: score,
    maxPoints: 100,
    status: 'normal',
    isOverridden: false,
    needsGrading: false,
    published: true,
    note: null,
    submissionId: null,
    feedbackReadAt: null,
    feedbackActedOn: false,
    hasFeedback: false,
  });

  const rows: ResolvedStudentRow[] = [
    {
      student: {
        id: 's-1',
        name: 'Alya Putri',
        email: 'alya@univ.ac.id',
        nim: '2301001',
        major: 'Informatika',
        year: '2023',
        initials: 'AP',
        language: 'id',
        practiceSessionsCount: 0,
        feedbackUptakeRate: 0,
        sectionId: 'sec-a',
        sectionName: 'Kelas A',
      },
      cellsByColumnId: {
        'col-uts': makeCell('col-uts', 's-1', 80),
        'col-tugas-1': makeCell('col-tugas-1', 's-1', 90),
      },
      componentSubtotals: {},
      finalPercentage: 86,
      letterGrade: 'A-',
      mutu: 3.7,
      coveredWeightPct: 100,
      configuredWeightPct: 100,
      missingCount: 0,
      hasHiddenGraded: false,
    
      // Fixture: both versions equal the official final.
      finalPercentageSkip: 86,
      letterGradeSkip: 'A-',
      mutuSkip: 3.7,
      finalPercentageZero: 86,
      letterGradeZero: 'A-',
      mutuZero: 3.7,
    },
    {
      student: {
        id: 's-2',
        name: '=Budi Santoso',
        email: 'budi@univ.ac.id',
        nim: '2301002',
        major: 'Informatika',
        year: '2023',
        initials: 'BS',
        language: 'id',
        practiceSessionsCount: 0,
        feedbackUptakeRate: 0,
        sectionId: 'sec-b',
        sectionName: 'Kelas B',
      },
      cellsByColumnId: {
        'col-uts': makeCell('col-uts', 's-2', null),
        'col-tugas-1': makeCell('col-tugas-1', 's-2', 70),
      },
      componentSubtotals: {},
      finalPercentage: 70,
      letterGrade: 'C+',
      mutu: 2.4,
      coveredWeightPct: 60,
      configuredWeightPct: 100,
      missingCount: 1,
      hasHiddenGraded: false,
    
      // Fixture: both versions equal the official final.
      finalPercentageSkip: 70,
      letterGradeSkip: 'C+',
      mutuSkip: 2.4,
      finalPercentageZero: 70,
      letterGradeZero: 'C+',
      mutuZero: 2.4,
    },
  ];

  return {
    courseId: 'c-1',
    courseCode: 'IF201',
    courseTitle: 'Struktur Data',
    semester: '2026/1',
    calculationMode: 'points_fallback',
    configuredWeightPct: 100,
    rpsWeightBalanced: true,
    components: [],
    groups: [],
    columns: [colManual, colAssign],
    rows,
    totalUnreleasedCount: 0,
    classAveragePct: 78,
    zeroFillColumnIds: [],
  };
}

test('Export presets: Summary, Detailed, SIAKAD (with overrides), and Import Template', () => {
  const ledger = makeFixtureLedger();
  const overrides = new Map<string, FinalGradeOverrideRecord>([
    [
      's-2',
      {
        courseId: 'c-1',
        studentId: 's-2',
        score: 88,
        note: 'Remedial approved',
        updatedAt: '2026-11-30T00:00:00Z',
      },
    ],
  ]);

  // 1) Formula neutralization on text cells
  assert.equal(sanitizeSpreadsheetText('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetText('Normal Name'), 'Normal Name');

  // 2) SIAKAD preset reflects lecturer override & neutralizes formula name
  const siakad = buildGradebookExportModel(ledger, {
    preset: 'siakad',
    section: 'all',
    overridesByStudentId: overrides,
    includeOverrides: true,
    locale: 'id',
  });
  assert.equal(siakad.sheetName, 'SIAKAD');
  assert.equal(siakad.rows.length, 2);
  // Row 2 has override 88 -> grade A-, mutu 3.70, and sanitized name "'=Budi Santoso"
  assert.equal(siakad.rows[1][2].value, "'=Budi Santoso");
  assert.equal(siakad.rows[1][4].value, 88);
  assert.equal(siakad.rows[1][5].value, 'A-');
  assert.equal(siakad.rows[1][6].value, 3.7);

  // 3) Class-scoped Detailed preset
  const detailedA = buildGradebookExportModel(ledger, {
    preset: 'detailed',
    section: 'sec-a',
    locale: 'id',
  });
  assert.equal(detailedA.rows.length, 1);
  assert.ok(detailedA.headers.includes('UTS (100)'));
  assert.ok(detailedA.headers.includes('Tugas 1 (100)'));

  // 4) Import Template only includes manual columns (not synced Tugas 1) + guideSheet
  const tplBlank = buildGradebookExportModel(ledger, {
    preset: 'template',
    templatePrefill: false,
    locale: 'id',
  });
  assert.ok(tplBlank.headers.includes('UTS (Maks 100)'));
  assert.ok(!tplBlank.headers.some((h) => h.includes('Tugas 1')));
  assert.equal(tplBlank.rows[0][4].value, '');
  assert.ok(tplBlank.guideSheet && tplBlank.guideSheet.rows.length >= 4);

  const tplPrefill = buildGradebookExportModel(ledger, {
    preset: 'template',
    templatePrefill: true,
    locale: 'id',
  });
  assert.equal(tplPrefill.rows[0][4].value, 80);
  assert.equal(tplPrefill.rows[1][4].value, '');

  // 5) CSV serialization with semicolon delimiter + UTF-8 BOM
  const csv = formatExportModelAsCsv(siakad, { delimiter: ';', includeBom: true });
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('88.00;A-;3.70'));
  assert.equal(buildExportFilename('IF 201', 'siakad', 'xlsx', 'Kelas A'), 'penilaian-if-201-siakad-kelas-a.xlsx');
});

test('CSV parsing, header auto-detection, and read-only column protection', () => {
  const ledger = makeFixtureLedger();
  const csv =
    '\uFEFFNIM;Nama Mahasiswa;Email;UTS (Maks 100);Tugas 1 (100);Praktikum (Maks 50)\r\n' +
    '2301001;Alya Putri;alya@univ.ac.id;85;95;45,5\r\n' +
    ';Budi;budi@univ.ac.id;Izin;75;40\r\n';

  const matrix = parseCsvToMatrix(csv);
  const sheet = normalizeRawMatrix('CSV', matrix);
  assert.equal(sheet.headers.length, 6);
  assert.equal(sheet.rows.length, 2);

  const ids = detectIdentifierColumns(sheet.headers);
  assert.equal(ids.nimColIndex, 0);
  assert.equal(ids.nameColIndex, 1);
  assert.equal(ids.emailColIndex, 2);

  const mappings = buildInitialColumnMappings(sheet, ledger.columns, ids);
  const utsMap = mappings.find((m) => m.header.startsWith('UTS'));
  const tugasMap = mappings.find((m) => m.header.startsWith('Tugas 1'));
  const prakMap = mappings.find((m) => m.header.startsWith('Praktikum'));

  assert.equal(utsMap?.action, 'map');
  assert.equal(utsMap?.targetColumnId, 'col-uts');

  // Tugas 1 is an automatic assignment column -> protected & skipped
  assert.equal(tugasMap?.action, 'skip');
  assert.equal(tugasMap?.readOnlyMatchTitle, 'Tugas 1');

  // Praktikum is a new numeric column -> auto-proposed as create with maxPoints 50
  assert.equal(prakMap?.action, 'create');
  assert.equal(prakMap?.newTitle, 'Praktikum');
  assert.equal(prakMap?.newMaxPoints, 50);
});

test('Score parser handles blanks, excused, comma decimals, and rejects invalid/out-of-range values', () => {
  assert.deepEqual(parseImportedScoreCell('', 100), { kind: 'blank' });
  assert.deepEqual(parseImportedScoreCell('-', 100), { kind: 'blank' });
  assert.deepEqual(parseImportedScoreCell('Izin', 100), { kind: 'excused' });
  assert.deepEqual(parseImportedScoreCell('Excused', 100), { kind: 'excused' });
  assert.deepEqual(parseImportedScoreCell('87,5', 100), { kind: 'score', value: 87.5 });
  assert.deepEqual(parseImportedScoreCell('105', 100), { kind: 'invalid', reason: 'out_of_range' });
  assert.deepEqual(parseImportedScoreCell('-5', 100), { kind: 'invalid', reason: 'negative' });
  assert.deepEqual(parseImportedScoreCell('abc', 100), { kind: 'invalid', reason: 'not_a_number' });
});

test('Import diff planner: NIM-then-email matching, fill_empty vs overwrite, duplicates, manual link, and skipped CSV report', () => {
  const ledger = makeFixtureLedger();
  const sheet = normalizeRawMatrix('Sheet1', [
    ['NIM', 'Email', 'Nama', 'UTS (Maks 100)', 'Kuis Baru (Maks 100)'],
    ['2301001', 'wrong@x.id', 'Alya', '92', '88'], // NIM match; UTS already 80
    ['', 'budi@univ.ac.id', 'Budi', 'Izin', '120'], // Email fallback; UTS empty -> excused; Kuis 120 invalid (>100)
    ['2301001', 'alya@univ.ac.id', 'Alya Dup', '99', '99'], // Duplicate of row 2
    ['9999999', 'unknown@univ.ac.id', 'Ghost Student', '77', '77'], // Unmatched
  ]);

  const ids = detectIdentifierColumns(sheet.headers);
  const mappings = buildInitialColumnMappings(sheet, ledger.columns, ids);

  // Mode 1: fill_empty protects Alya's existing UTS=80
  const fillPlan = computeGradebookImportPlan({
    sheet,
    ledger,
    activeSection: 'sec-a',
    identifiers: ids,
    columnMappings: mappings,
    importMode: 'fill_empty',
    manualRowLinks: {},
  });

  assert.equal(fillPlan.summary.matchedStudents, 2);
  assert.equal(fillPlan.summary.unmatchedRows, 1);
  assert.equal(fillPlan.summary.duplicateRows, 1);
  assert.equal(fillPlan.summary.crossClassRows, 1); // Budi is in Kelas B while activeSection is Kelas A
  assert.equal(fillPlan.summary.cellsKeptExisting, 1); // Alya UTS kept
  assert.equal(fillPlan.summary.cellsToOverwrite, 0);
  assert.equal(fillPlan.summary.cellsToCreate, 2); // Alya Kuis=88 + Budi UTS=Izin
  assert.equal(fillPlan.summary.invalidCells, 1); // Budi Kuis=120

  // Mode 2: overwrite updates Alya's UTS 80 -> 92
  const overwritePlan = computeGradebookImportPlan({
    sheet,
    ledger,
    activeSection: 'all',
    identifiers: ids,
    columnMappings: mappings,
    importMode: 'overwrite',
    manualRowLinks: { 5: 'skip' },
  });

  assert.equal(overwritePlan.summary.cellsToOverwrite, 1);
  assert.equal(overwritePlan.summary.unmatchedRows, 0);
  assert.equal(overwritePlan.summary.skippedUnmatchedRows, 1);

  const reportCsv = formatSkippedImportReportCsv(overwritePlan, 'en');
  assert.ok(reportCsv.includes('Ghost Student'));
  assert.ok(reportCsv.includes('Duplicate student row'));
  assert.ok(reportCsv.includes('Score exceeds max (100)'));
});
