/**
 * Pure domain helpers for Gradebook Export & Import (CSV and Excel .xlsx):
 * - Four export presets: Summary, Detailed, SIAKAD Final Sheet, and Import Template
 * - Spreadsheet formula-injection neutralization for both CSV and .xlsx text cells
 * - RFC-4180 CSV parsing with automatic delimiter detection (comma, semicolon, tab)
 * - Sheet normalization with strict row/column caps
 * - Automatic identifier (NIM, Email, Name) and manual score column mapping
 * - Read-only synced column protection (assignment / live_session / attendance)
 * - Student matching (NIM first, email fallback, manual override) & duplicate detection
 * - Live cell-level diff planning (fill_empty vs overwrite) and skipped-rows report
 */
import type { GradebookEntryStatus } from '../types/lms';
import {
  sanitizeCsvCell,
  type CourseGradebookLedger,
  type ResolvedGradebookColumn,
  type ResolvedStudentRow,
} from './gradebook';
import { filterBySection, type SectionSelection } from './penilaianSort';
import {
  classifyStudentGradeStatus,
  computeEffectiveFinalGrade,
  PASS_LINE_PCT,
  type FinalGradeOverrideRecord,
} from './penilaianWorkspace';

// ==========================================
// 1. CONSTANTS & TYPES
// ==========================================
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_COLS = 100;

export type GradebookExportFormat = 'xlsx' | 'csv';
export type GradebookExportPreset = 'summary' | 'detailed' | 'siakad' | 'template';
export type GradebookImportMode = 'fill_empty' | 'overwrite';

export interface ExportTableCell {
  value: string | number | null;
  kind: 'text' | 'number';
  format?: string;
  align?: 'left' | 'center' | 'right';
}

export interface ExportSheetModel {
  sheetName: string;
  headers: string[];
  colWidths: number[];
  rows: ExportTableCell[][];
}

export interface ExportTableModel extends ExportSheetModel {
  guideSheet?: ExportSheetModel;
}

export interface BuildExportModelOptions {
  preset: GradebookExportPreset;
  section?: SectionSelection;
  overridesByStudentId?: ReadonlyMap<string, FinalGradeOverrideRecord>;
  includeOverrides?: boolean;
  templatePrefill?: boolean;
  locale?: 'id' | 'en';
}

export interface ParsedSpreadsheetRow {
  /** 1-based row number in the original spreadsheet (header is usually row 1, first data row is 2). */
  rowNumber: number;
  cells: string[];
}

export interface ParsedSheet {
  name: string;
  headers: string[];
  rows: ParsedSpreadsheetRow[];
  truncatedRows?: boolean;
  truncatedCols?: boolean;
}

export interface IdentifierColumnSelection {
  nimColIndex: number | null;
  emailColIndex: number | null;
  nameColIndex: number | null;
}

export type ColumnMappingAction = 'map' | 'create' | 'skip';

export interface ImportColumnMapping {
  colIndex: number;
  header: string;
  action: ColumnMappingAction;
  /** Used when action === 'map'. References ResolvedGradebookColumn.id. */
  targetColumnId: string | null;
  /** Used when action === 'create'. */
  newTitle: string;
  newMaxPoints: number;
  newWeight: number | null;
  newComponentCode: string | null;
  /** Populated when header matches a non-manual synced column so UI can explain why it is skipped. */
  readOnlyMatchTitle: string | null;
  sampleValues: string[];
}

export type CellDiffOperation =
  | 'create'
  | 'overwrite'
  | 'keep_existing'
  | 'unchanged'
  | 'skip_blank'
  | 'invalid';

export type CellValidationReason = 'out_of_range' | 'not_a_number' | 'negative';

export interface PlannedCellDiff {
  colIndex: number;
  mappingKey: string;
  columnTitle: string;
  targetColumnId: string | null;
  isNewColumn: boolean;
  maxPoints: number;
  rawValue: string;
  operation: CellDiffOperation;
  previousScore: number | null;
  previousStatus: GradebookEntryStatus;
  nextScore: number | null;
  nextStatus: GradebookEntryStatus;
  validationReason?: CellValidationReason;
}

export type RowMatchMethod = 'nim' | 'email' | 'manual' | 'unmatched' | 'skipped_unmatched';

export interface PlannedRowDiff {
  rowNumber: number;
  rawNim: string;
  rawEmail: string;
  rawName: string;
  matchMethod: RowMatchMethod;
  matchedRow: ResolvedStudentRow | null;
  isDuplicate: boolean;
  duplicateOfRowNumber: number | null;
  outsideActiveSection: boolean;
  cells: PlannedCellDiff[];
}

export interface GradebookImportPlanSummary {
  totalRows: number;
  matchedStudents: number;
  unmatchedRows: number;
  skippedUnmatchedRows: number;
  duplicateRows: number;
  crossClassRows: number;
  columnsMapped: number;
  columnsToCreate: number;
  cellsToCreate: number;
  cellsToOverwrite: number;
  cellsKeptExisting: number;
  cellsUnchanged: number;
  invalidCells: number;
  totalWrites: number;
}

export interface GradebookImportPlan {
  rows: PlannedRowDiff[];
  summary: GradebookImportPlanSummary;
  activeMappings: ImportColumnMapping[];
}

// ==========================================
// 2. FORMULA SAFETY & TEXT HELPERS
// ==========================================
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralize spreadsheet formula control prefixes on text cells for both CSV and .xlsx exports.
 */
export function sanitizeSpreadsheetText(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const text = String(raw);
  if (!text) return '';
  if (FORMULA_PREFIX_RE.test(text)) {
    return `'${text}`;
  }
  return text;
}

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function slugifyPart(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function buildExportFilename(
  courseCode: string,
  preset: GradebookExportPreset,
  format: GradebookExportFormat,
  classLabel?: string | null
): string {
  const code = slugifyPart(courseCode) || 'course';
  const cls = classLabel ? `-${slugifyPart(classLabel)}` : '';
  const presetTag =
    preset === 'template' ? 'template-impor' : preset === 'siakad' ? 'siakad' : preset;
  return `penilaian-${code}-${presetTag}${cls}.${format}`;
}

function filterLedgerRowsBySection(
  ledger: CourseGradebookLedger,
  section: SectionSelection
): ResolvedStudentRow[] {
  if (section === 'all') return ledger.rows;
  return filterBySection(
    ledger.rows.map((row) => ({ row, sectionId: row.student.sectionId ?? null })),
    section
  ).map((item) => item.row);
}

function textCell(value: string | null | undefined, align: 'left' | 'center' | 'right' = 'left'): ExportTableCell {
  return {
    value: sanitizeSpreadsheetText(value ?? ''),
    kind: 'text',
    align,
  };
}

function numberCell(value: number | null | undefined, format?: string): ExportTableCell {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { value: null, kind: 'text', align: 'right' };
  }
  return {
    value,
    kind: 'number',
    format,
    align: 'right',
  };
}

function formatStatusLabel(
  status: ReturnType<typeof classifyStudentGradeStatus>,
  locale: 'id' | 'en'
): string {
  if (locale === 'en') {
    switch (status) {
      case 'published':
        return 'Published';
      case 'complete':
        return 'Complete';
      case 'incomplete':
        return 'Incomplete';
      default:
        return 'Ungraded';
    }
  }
  switch (status) {
    case 'published':
      return 'Diterbitkan';
    case 'complete':
      return 'Selesai';
    case 'incomplete':
      return 'Belum lengkap';
    default:
      return 'Belum dinilai';
  }
}

function formatSiakadRemark(
  finalPercentage: number | null,
  status: ReturnType<typeof classifyStudentGradeStatus>,
  locale: 'id' | 'en'
): string {
  if (finalPercentage === null) {
    return locale === 'en' ? 'Ungraded' : 'Belum Dinilai';
  }
  if (status === 'incomplete') {
    return locale === 'en'
      ? finalPercentage >= PASS_LINE_PCT
        ? 'Passing (Incomplete)'
        : 'Below Pass Line (Incomplete)'
      : finalPercentage >= PASS_LINE_PCT
        ? 'Lulus (Belum Lengkap)'
        : 'Tidak Lulus (Belum Lengkap)';
  }
  if (finalPercentage >= PASS_LINE_PCT) {
    return locale === 'en' ? 'Pass' : 'Lulus';
  }
  return locale === 'en' ? 'Not Pass' : 'Tidak Lulus';
}

// ==========================================
// 3. EXPORT TABLE BUILDERS (4 PRESETS)
// ==========================================
export function buildGradebookExportModel(
  ledger: CourseGradebookLedger,
  options: BuildExportModelOptions
): ExportTableModel {
  const section = options.section ?? 'all';
  const locale = options.locale ?? 'id';
  const includeOverrides = options.includeOverrides ?? true;
  const templatePrefill = options.templatePrefill ?? false;
  const overrides = options.overridesByStudentId ?? new Map<string, FinalGradeOverrideRecord>();

  const sourceRows = filterLedgerRowsBySection(ledger, section);
  const hasMultiClass = ledger.rows.some((r) => Boolean(r.student.sectionId));
  const includeClassCol = section === 'all' && hasMultiClass;

  // --- PRESET 4: IMPORT TEMPLATE ---
  if (options.preset === 'template') {
    const manualCols = ledger.columns.filter((c) => c.sourceType === 'manual');
    const headers: string[] = [
      'NIM',
      locale === 'en' ? 'Student Name' : 'Nama Mahasiswa',
      'Email',
      locale === 'en' ? 'Class' : 'Kelas',
    ];
    const colWidths: number[] = [18, 28, 28, 14];

    if (manualCols.length > 0) {
      for (const col of manualCols) {
        headers.push(
          locale === 'en'
            ? `${col.title} (Max ${col.maxPoints})`
            : `${col.title} (Maks ${col.maxPoints})`
        );
        colWidths.push(Math.max(18, Math.min(30, col.title.length + 12)));
      }
    } else {
      headers.push(locale === 'en' ? 'New Score (Max 100)' : 'Nilai Baru (Maks 100)');
      colWidths.push(22);
    }

    const rows: ExportTableCell[][] = sourceRows.map((row) => {
      const cells: ExportTableCell[] = [
        textCell(row.student.nim || row.student.id),
        textCell(row.student.name),
        textCell(row.student.email ?? ''),
        textCell(row.student.sectionName ?? ''),
      ];
      if (manualCols.length > 0) {
        for (const col of manualCols) {
          if (!templatePrefill) {
            cells.push(textCell(''));
          } else {
            const cell = row.cellsByColumnId[col.id];
            if (!cell) cells.push(textCell(''));
            else if (cell.status === 'excused') cells.push(textCell(locale === 'en' ? 'Excused' : 'Izin', 'center'));
            else if (cell.score === null) cells.push(textCell(''));
            else cells.push(numberCell(cell.score));
          }
        }
      } else {
        cells.push(textCell(''));
      }
      return cells;
    });

    const guideSheet: ExportSheetModel = {
      sheetName: locale === 'en' ? 'Guide' : 'Panduan',
      headers: [
        locale === 'en' ? 'Field / Rule' : 'Kolom / Aturan',
        locale === 'en' ? 'Instructions' : 'Petunjuk Pengisian',
      ],
      colWidths: [26, 68],
      rows:
        locale === 'en'
          ? [
              [textCell('Student matching'), textCell('Keep NIM or Email unchanged so rows match enrolled students automatically.')],
              [textCell('Valid score values'), textCell('Enter numbers between 0 and the column Max points (for example 85 or 85.5).')],
              [textCell('Excused status'), textCell('Type Excused or Izin to mark a student excused without recording zero.')],
              [textCell('Blank cells'), textCell('Leave a cell blank to keep the existing score unchanged (blank never means zero).')],
              [textCell('Adding new columns'), textCell('Add extra columns on the right; you can create new manual grade components during import.')],
            ]
          : [
              [textCell('Pencocokan mahasiswa'), textCell('Jangan ubah kolom NIM atau Email agar baris cocok otomatis dengan mahasiswa terdaftar.')],
              [textCell('Format nilai angka'), textCell('Isi angka antara 0 sampai batas Maks kolom (contoh: 85 atau 85.5).')],
              [textCell('Status Izin'), textCell('Ketik Izin atau Excused untuk menandai izin tanpa memasukkan nilai nol.')],
              [textCell('Sel kosong'), textCell('Kosongkan sel jika belum dinilai; sel kosong tidak akan mengubah nilai yang ada menjadi nol.')],
              [textCell('Tambah kolom baru'), textCell('Anda boleh menambah kolom nilai baru di sisi kanan untuk dibuat sebagai komponen manual saat impor.')],
            ],
    };

    return {
      sheetName: locale === 'en' ? 'Import Template' : 'Templat Impor',
      headers,
      colWidths,
      rows,
      guideSheet,
    };
  }

  // --- PRESET 3: SIAKAD FINAL SHEET ---
  if (options.preset === 'siakad') {
    const headers =
      locale === 'en'
        ? ['No', 'NIM', 'Student Name', 'Class', 'Final Score', 'Letter Grade', 'Grade Point', 'Remarks']
        : ['No', 'NIM', 'Nama Mahasiswa', 'Kelas', 'Nilai Angka', 'Nilai Huruf', 'Bobot (Mutu)', 'Keterangan'];
    const colWidths = [6, 18, 28, 14, 14, 13, 14, 24];

    const rows: ExportTableCell[][] = sourceRows.map((row, idx) => {
      const ov = includeOverrides ? overrides.get(row.student.id) ?? null : null;
      const eff = computeEffectiveFinalGrade(row, ov);
      const status = classifyStudentGradeStatus(row, ledger.columns, ov);
      return [
        numberCell(idx + 1),
        textCell(row.student.nim || row.student.id),
        textCell(row.student.name),
        textCell(row.student.sectionName ?? '-'),
        eff.finalPercentage !== null
          ? numberCell(roundTwoDecimals(eff.finalPercentage), '0.00')
          : textCell(''),
        textCell(eff.letterGrade ?? '', 'center'),
        eff.mutu !== null ? numberCell(roundTwoDecimals(eff.mutu), '0.00') : textCell(''),
        textCell(formatSiakadRemark(eff.finalPercentage, status, locale)),
      ];
    });

    return {
      sheetName: 'SIAKAD',
      headers,
      colWidths,
      rows,
    };
  }

  // --- PRESET 1 & 2: SUMMARY & DETAILED ---
  const isDetailed = options.preset === 'detailed';
  const hasAnyOverride =
    includeOverrides && sourceRows.some((r) => overrides.has(r.student.id));

  const headers: string[] = [
    'NIM',
    locale === 'en' ? 'Student Name' : 'Nama Mahasiswa',
    'Email',
  ];
  const colWidths: number[] = [18, 28, 28];

  if (includeClassCol) {
    headers.push(locale === 'en' ? 'Class' : 'Kelas');
    colWidths.push(14);
  }

  const detailCols = isDetailed ? ledger.columns : [];
  for (const col of detailCols) {
    headers.push(`${col.title} (${col.maxPoints})`);
    colWidths.push(Math.max(16, Math.min(28, col.title.length + 8)));
  }

  if (ledger.calculationMode === 'rps_weighted') {
    for (const comp of ledger.components) {
      headers.push(`${comp.title} (${comp.weight ?? 0}%)`);
      colWidths.push(Math.max(16, Math.min(28, comp.title.length + 8)));
    }
  }

  headers.push(
    locale === 'en' ? 'Final Score' : 'Nilai Akhir',
    locale === 'en' ? 'Letter Grade' : 'Nilai Huruf',
    locale === 'en' ? 'Grade Point' : 'Mutu',
    'Status'
  );
  colWidths.push(13, 12, 11, 16);

  if (hasAnyOverride && !isDetailed) {
    headers.push(locale === 'en' ? 'Adjustment Note' : 'Catatan Penyesuaian');
    colWidths.push(28);
  }

  const rows: ExportTableCell[][] = sourceRows.map((row) => {
    const ov = includeOverrides ? overrides.get(row.student.id) ?? null : null;
    const eff = computeEffectiveFinalGrade(row, ov);
    const status = classifyStudentGradeStatus(row, ledger.columns, ov);

    const cells: ExportTableCell[] = [
      textCell(row.student.nim || row.student.id),
      textCell(row.student.name),
      textCell(row.student.email ?? ''),
    ];
    if (includeClassCol) {
      cells.push(textCell(row.student.sectionName ?? ''));
    }

    for (const col of detailCols) {
      const cell = row.cellsByColumnId[col.id];
      if (!cell) {
        cells.push(textCell(''));
      } else if (cell.status === 'excused') {
        cells.push(textCell(locale === 'en' ? 'Excused' : 'Izin', 'center'));
      } else if (cell.score === null) {
        cells.push(textCell(''));
      } else {
        cells.push(numberCell(cell.score));
      }
    }

    if (ledger.calculationMode === 'rps_weighted') {
      for (const comp of ledger.components) {
        const sub = row.componentSubtotals[comp.code];
        cells.push(
          sub?.percentage !== null && sub?.percentage !== undefined
            ? numberCell(sub.percentage)
            : textCell('')
        );
      }
    }

    cells.push(
      eff.finalPercentage !== null ? numberCell(eff.finalPercentage, '0.0') : textCell(''),
      textCell(eff.letterGrade ?? '', 'center'),
      eff.mutu !== null ? numberCell(eff.mutu, '0.00') : textCell(''),
      textCell(formatStatusLabel(status, locale))
    );

    if (hasAnyOverride && !isDetailed) {
      cells.push(textCell(eff.isOverridden ? eff.overrideNote ?? 'Manual override' : ''));
    }

    return cells;
  });

  return {
    sheetName: isDetailed
      ? locale === 'en'
        ? 'Detailed Grades'
        : 'Nilai Lengkap'
      : locale === 'en'
        ? 'Grade Summary'
        : 'Ringkasan Nilai',
    headers,
    colWidths,
    rows,
  };
}

export function formatExportModelAsCsv(
  model: ExportSheetModel,
  options?: { delimiter?: ',' | ';'; includeBom?: boolean }
): string {
  const delimiter = options?.delimiter ?? ',';
  const includeBom = options?.includeBom ?? true;

  const lines: string[] = [
    model.headers.map((h) => sanitizeCsvCell(h, delimiter)).join(delimiter),
  ];

  for (const row of model.rows) {
    const serialized = row
      .map((cell) => {
        if (cell.value === null || cell.value === undefined) return '';
        if (cell.kind === 'number' && typeof cell.value === 'number') {
          if (cell.format === '0.00') return sanitizeCsvCell(cell.value.toFixed(2), delimiter);
          if (cell.format === '0.0') return sanitizeCsvCell(cell.value.toFixed(1), delimiter);
          return sanitizeCsvCell(cell.value, delimiter);
        }
        // Note: textCell already neutralized formula prefixes, avoid double-prefixing
        const rawText = String(cell.value);
        if (
          rawText.includes(delimiter) ||
          rawText.includes('"') ||
          rawText.includes('\n') ||
          rawText.includes('\r')
        ) {
          return `"${rawText.replace(/"/g, '""')}"`;
        }
        return rawText;
      })
      .join(delimiter);
    lines.push(serialized);
  }

  const csv = lines.join('\r\n');
  return includeBom ? `\uFEFF${csv}` : csv;
}

// ==========================================
// 4. CSV PARSER & MATRIX NORMALIZER
// ==========================================
function detectCsvDelimiter(firstLine: string): ',' | ';' | '\t' {
  let commas = 0;
  let semicolons = 0;
  let tabs = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semicolons++;
      else if (ch === '\t') tabs++;
    }
  }
  if (semicolons > commas && semicolons >= tabs) return ';';
  if (tabs > commas && tabs > semicolons) return '\t';
  return ',';
}

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 BOM, quoted multiline values,
 * escaped quotes, and automatic delimiter detection (comma, semicolon, tab).
 */
export function parseCsvToMatrix(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  const firstNewline = cleaned.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? cleaned : cleaned.slice(0, firstNewline);
  const delimiter = detectCsvDelimiter(firstLine);

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i++;
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

function cellToTrimmedString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? '' : val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  // Strip single leading formula escape quote produced by our own sanitizer if re-imported
  if (str.length >= 2 && str.startsWith("'") && FORMULA_PREFIX_RE.test(str.slice(1))) {
    return str.slice(1).trim();
  }
  return str;
}

export function normalizeRawMatrix(
  sheetName: string,
  matrix: readonly (readonly unknown[])[]
): ParsedSheet {
  // Find first non-empty row as header row
  let headerRowIdx = -1;
  for (let i = 0; i < matrix.length; i++) {
    const row = matrix[i];
    if (row && row.some((cell) => cellToTrimmedString(cell) !== '')) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    return { name: sheetName, headers: [], rows: [] };
  }

  const rawHeaderRow = matrix[headerRowIdx] ?? [];
  let maxColCount = rawHeaderRow.length;
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    if (matrix[r] && matrix[r].length > maxColCount) {
      maxColCount = matrix[r].length;
    }
  }

  const truncatedCols = maxColCount > MAX_IMPORT_COLS;
  const colCount = Math.min(maxColCount, MAX_IMPORT_COLS);

  const seenHeaders = new Map<string, number>();
  const headers: string[] = [];
  for (let c = 0; c < colCount; c++) {
    const base = cellToTrimmedString(rawHeaderRow[c]) || `Column ${c + 1}`;
    const count = seenHeaders.get(base.toLowerCase()) ?? 0;
    seenHeaders.set(base.toLowerCase(), count + 1);
    headers.push(count === 0 ? base : `${base} (${count + 1})`);
  }

  const parsedRows: ParsedSpreadsheetRow[] = [];
  let truncatedRows = false;

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rawRow = matrix[r] ?? [];
    const cells: string[] = [];
    let hasAnyValue = false;
    for (let c = 0; c < colCount; c++) {
      const val = cellToTrimmedString(rawRow[c]);
      if (val !== '') hasAnyValue = true;
      cells.push(val);
    }
    if (!hasAnyValue) continue;
    if (parsedRows.length >= MAX_IMPORT_ROWS) {
      truncatedRows = true;
      break;
    }
    parsedRows.push({
      rowNumber: r + 1,
      cells,
    });
  }

  return {
    name: sheetName,
    headers,
    rows: parsedRows,
    truncatedRows,
    truncatedCols,
  };
}

// ==========================================
// 5. IDENTIFIER & COLUMN AUTO-DETECTION
// ==========================================
function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NIM_ALIASES = new Set([
  'nim',
  'npm',
  'nrp',
  'nis',
  'no induk',
  'nomor induk',
  'student id',
  'student number',
  'id mahasiswa',
]);

const EMAIL_ALIASES = new Set([
  'email',
  'e mail',
  'surel',
  'alamat email',
  'student email',
  'email mahasiswa',
]);

const NAME_ALIASES = new Set([
  'nama',
  'nama mahasiswa',
  'nama lengkap',
  'name',
  'student name',
  'full name',
  'mahasiswa',
]);

const SKIP_HELPER_HEADERS = new Set([
  'no',
  'nomor',
  'number',
  'kelas',
  'class',
  'section',
  'rombel',
  'nilai akhir',
  'nilai angka',
  'final score',
  'final grade',
  'total',
  'nilai huruf',
  'letter grade',
  'grade',
  'huruf',
  'mutu',
  'bobot mutu',
  'grade point',
  'ipk',
  'status',
  'status kelengkapan',
  'status publikasi',
  'keterangan',
  'remarks',
  'catatan penyesuaian',
  'adjustment note',
]);

export function detectIdentifierColumns(headers: readonly string[]): IdentifierColumnSelection {
  let nimColIndex: number | null = null;
  let emailColIndex: number | null = null;
  let nameColIndex: number | null = null;

  headers.forEach((header, idx) => {
    const key = normalizeHeaderKey(header);
    if (nimColIndex === null && (NIM_ALIASES.has(key) || key.startsWith('nim '))) {
      nimColIndex = idx;
      return;
    }
    if (emailColIndex === null && (EMAIL_ALIASES.has(key) || key.includes('email') || key.includes('surel'))) {
      emailColIndex = idx;
      return;
    }
    if (nameColIndex === null && NAME_ALIASES.has(key)) {
      nameColIndex = idx;
    }
  });

  return { nimColIndex, emailColIndex, nameColIndex };
}

function extractMaxPointsHint(header: string): number {
  const match = header.match(/\((?:maks|max)?\s*(\d+(?:[.,]\d+)?)\s*\)/i);
  if (!match) return 100;
  const parsed = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000) return 100;
  return roundTwoDecimals(parsed);
}

function cleanColumnTitleFromHeader(header: string): string {
  return header
    .replace(/\((?:maks|max)?\s*\d+(?:[.,]\d+)?\s*\)/gi, '')
    .trim() || header.trim();
}

export function buildInitialColumnMappings(
  sheet: ParsedSheet,
  existingColumns: readonly ResolvedGradebookColumn[],
  identifiers: IdentifierColumnSelection
): ImportColumnMapping[] {
  const manualByNormTitle = new Map<string, ResolvedGradebookColumn>();
  const readOnlyByNormTitle = new Map<string, ResolvedGradebookColumn>();

  for (const col of existingColumns) {
    const norm = normalizeHeaderKey(col.title);
    if (col.sourceType === 'manual') {
      if (!manualByNormTitle.has(norm)) manualByNormTitle.set(norm, col);
    } else if (!readOnlyByNormTitle.has(norm)) {
      readOnlyByNormTitle.set(norm, col);
    }
  }

  const mappings: ImportColumnMapping[] = [];

  sheet.headers.forEach((header, colIndex) => {
    const isIdentifier =
      colIndex === identifiers.nimColIndex ||
      colIndex === identifiers.emailColIndex ||
      colIndex === identifiers.nameColIndex;
    if (isIdentifier) return;

    const sampleValues: string[] = [];
    for (const row of sheet.rows) {
      const v = row.cells[colIndex] ?? '';
      if (v !== '' && sampleValues.length < 3) {
        sampleValues.push(v);
      }
      if (sampleValues.length >= 3) break;
    }

    const norm = normalizeHeaderKey(header);
    const cleanedTitle = cleanColumnTitleFromHeader(header);
    const maxHint = extractMaxPointsHint(header);

    // 1) Exact match to existing manual column
    const matchedManual = manualByNormTitle.get(norm);
    if (matchedManual) {
      mappings.push({
        colIndex,
        header,
        action: 'map',
        targetColumnId: matchedManual.id,
        newTitle: cleanedTitle,
        newMaxPoints: matchedManual.maxPoints,
        newWeight: null,
        newComponentCode: null,
        readOnlyMatchTitle: null,
        sampleValues,
      });
      return;
    }

    // 2) Matches a read-only synced column -> skip with explanation
    const matchedReadOnly = readOnlyByNormTitle.get(norm);
    if (matchedReadOnly) {
      mappings.push({
        colIndex,
        header,
        action: 'skip',
        targetColumnId: null,
        newTitle: cleanedTitle,
        newMaxPoints: maxHint,
        newWeight: null,
        newComponentCode: null,
        readOnlyMatchTitle: matchedReadOnly.title,
        sampleValues,
      });
      return;
    }

    // 3) Known helper/summary columns -> skip
    if (SKIP_HELPER_HEADERS.has(norm)) {
      mappings.push({
        colIndex,
        header,
        action: 'skip',
        targetColumnId: null,
        newTitle: cleanedTitle,
        newMaxPoints: maxHint,
        newWeight: null,
        newComponentCode: null,
        readOnlyMatchTitle: null,
        sampleValues,
      });
      return;
    }

    // 4) Unmapped score-like column -> propose 'create' if samples look numeric/excused or empty template column
    const looksNumericOrExcused =
      sampleValues.length === 0 ||
      sampleValues.some((v) => {
        const p = parseImportedScoreCell(v, 10000);
        return p.kind === 'score' || p.kind === 'excused';
      });

    mappings.push({
      colIndex,
      header,
      action: looksNumericOrExcused ? 'create' : 'skip',
      targetColumnId: null,
      newTitle: cleanedTitle,
      newMaxPoints: maxHint,
      newWeight: null,
      newComponentCode: null,
      readOnlyMatchTitle: null,
      sampleValues,
    });
  });

  return mappings;
}

// ==========================================
// 6. SCORE PARSER & DIFF PLANNER
// ==========================================
export type ParsedScoreResult =
  | { kind: 'blank' }
  | { kind: 'excused' }
  | { kind: 'score'; value: number }
  | { kind: 'invalid'; reason: CellValidationReason };

const EXCUSED_TOKENS = new Set(['izin', 'excused', 'i', 'sakit/izin', 'dispensasi']);

export function parseImportedScoreCell(raw: string, maxPoints: number): ParsedScoreResult {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '—' || trimmed === '–') {
    return { kind: 'blank' };
  }
  const lower = trimmed.toLowerCase();
  if (EXCUSED_TOKENS.has(lower)) {
    return { kind: 'excused' };
  }

  // Handle standard decimals ("85.5") and Indonesian comma decimals ("85,5")
  let normalized = trimmed.replace(/\s+/g, '');
  if (/^-?\d+,\d+$/.test(normalized)) {
    normalized = normalized.replace(',', '.');
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return { kind: 'invalid', reason: 'not_a_number' };
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { kind: 'invalid', reason: 'not_a_number' };
  }
  if (num < 0) {
    return { kind: 'invalid', reason: 'negative' };
  }
  if (num > maxPoints) {
    return { kind: 'invalid', reason: 'out_of_range' };
  }
  return { kind: 'score', value: roundTwoDecimals(num) };
}

function normalizeNim(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export interface ComputeImportPlanInput {
  sheet: ParsedSheet;
  ledger: CourseGradebookLedger;
  activeSection: SectionSelection;
  identifiers: IdentifierColumnSelection;
  columnMappings: readonly ImportColumnMapping[];
  importMode: GradebookImportMode;
  /** Manual resolutions for unmatched rows: rowNumber -> studentId or 'skip'. */
  manualRowLinks: Readonly<Record<number, string>>;
}

export function computeGradebookImportPlan(
  input: ComputeImportPlanInput
): GradebookImportPlan {
  const {
    sheet,
    ledger,
    activeSection,
    identifiers,
    columnMappings,
    importMode,
    manualRowLinks,
  } = input;

  // Build student lookup maps on the full course ledger
  const byStudentId = new Map<string, ResolvedStudentRow>();
  const byNim = new Map<string, ResolvedStudentRow>();
  const byEmail = new Map<string, ResolvedStudentRow>();

  for (const row of ledger.rows) {
    byStudentId.set(row.student.id, row);
    if (row.student.nim) {
      const k = normalizeNim(row.student.nim);
      if (k && !byNim.has(k)) byNim.set(k, row);
    }
    if (row.student.email) {
      const e = normalizeEmail(row.student.email);
      if (e && !byEmail.has(e)) byEmail.set(e, row);
    }
  }

  const columnById = new Map<string, ResolvedGradebookColumn>();
  for (const col of ledger.columns) {
    columnById.set(col.id, col);
  }

  // Only allow mapping to existing manual columns or creating new manual columns
  const activeMappings = columnMappings.filter((m) => {
    if (m.action === 'map') {
      const col = m.targetColumnId ? columnById.get(m.targetColumnId) : null;
      return Boolean(col && col.sourceType === 'manual');
    }
    if (m.action === 'create') {
      return m.newTitle.trim().length > 0 && Number.isFinite(m.newMaxPoints) && m.newMaxPoints > 0;
    }
    return false;
  });

  const seenStudentFirstRow = new Map<string, number>();
  const plannedRows: PlannedRowDiff[] = [];

  let matchedStudents = 0;
  let unmatchedRows = 0;
  let skippedUnmatchedRows = 0;
  let duplicateRows = 0;
  let crossClassRows = 0;
  let cellsToCreate = 0;
  let cellsToOverwrite = 0;
  let cellsKeptExisting = 0;
  let cellsUnchanged = 0;
  let invalidCells = 0;

  for (const rawRow of sheet.rows) {
    const rawNim =
      identifiers.nimColIndex !== null ? rawRow.cells[identifiers.nimColIndex] ?? '' : '';
    const rawEmail =
      identifiers.emailColIndex !== null ? rawRow.cells[identifiers.emailColIndex] ?? '' : '';
    const rawName =
      identifiers.nameColIndex !== null ? rawRow.cells[identifiers.nameColIndex] ?? '' : '';

    const manualChoice = manualRowLinks[rawRow.rowNumber];
    let matchMethod: RowMatchMethod = 'unmatched';
    let matchedRow: ResolvedStudentRow | null = null;

    if (manualChoice === 'skip') {
      matchMethod = 'skipped_unmatched';
    } else if (manualChoice && byStudentId.has(manualChoice)) {
      matchedRow = byStudentId.get(manualChoice) ?? null;
      matchMethod = 'manual';
    } else {
      const normNim = normalizeNim(rawNim);
      const normEmail = normalizeEmail(rawEmail);
      if (normNim && byNim.has(normNim)) {
        matchedRow = byNim.get(normNim) ?? null;
        matchMethod = 'nim';
      } else if (normEmail && byEmail.has(normEmail)) {
        matchedRow = byEmail.get(normEmail) ?? null;
        matchMethod = 'email';
      } else {
        matchMethod = 'unmatched';
      }
    }

    let isDuplicate = false;
    let duplicateOfRowNumber: number | null = null;
    let outsideActiveSection = false;

    if (matchedRow) {
      const prevRowNum = seenStudentFirstRow.get(matchedRow.student.id);
      if (prevRowNum !== undefined) {
        isDuplicate = true;
        duplicateOfRowNumber = prevRowNum;
        duplicateRows += 1;
      } else {
        seenStudentFirstRow.set(matchedRow.student.id, rawRow.rowNumber);
        matchedStudents += 1;
      }

      if (activeSection !== 'all') {
        const studentSec = matchedRow.student.sectionId ?? null;
        if (activeSection === 'unassigned') {
          outsideActiveSection = studentSec !== null;
        } else {
          outsideActiveSection = studentSec !== activeSection;
        }
        if (outsideActiveSection && !isDuplicate) {
          crossClassRows += 1;
        }
      }
    } else if (matchMethod === 'unmatched') {
      unmatchedRows += 1;
    } else {
      skippedUnmatchedRows += 1;
    }

    const plannedCells: PlannedCellDiff[] = [];

    for (const mapping of activeMappings) {
      const existingCol =
        mapping.action === 'map' && mapping.targetColumnId
          ? columnById.get(mapping.targetColumnId) ?? null
          : null;
      const isNewColumn = mapping.action === 'create';
      const maxPoints = isNewColumn
        ? mapping.newMaxPoints
        : existingCol?.maxPoints ?? 100;
      const columnTitle = isNewColumn
        ? mapping.newTitle.trim()
        : existingCol?.title ?? mapping.header;
      const mappingKey = isNewColumn
        ? `new:${mapping.colIndex}`
        : `col:${existingCol?.id ?? mapping.colIndex}`;

      const rawValue = rawRow.cells[mapping.colIndex] ?? '';
      const parsed = parseImportedScoreCell(rawValue, maxPoints);

      const prevCell =
        matchedRow && existingCol ? matchedRow.cellsByColumnId[existingCol.id] : undefined;
      const previousScore = prevCell?.score ?? null;
      const previousStatus: GradebookEntryStatus = prevCell?.status ?? 'normal';
      const hasExistingValue = previousScore !== null || previousStatus === 'excused';

      if (parsed.kind === 'blank') {
        plannedCells.push({
          colIndex: mapping.colIndex,
          mappingKey,
          columnTitle,
          targetColumnId: existingCol?.id ?? null,
          isNewColumn,
          maxPoints,
          rawValue,
          operation: 'skip_blank',
          previousScore,
          previousStatus,
          nextScore: previousScore,
          nextStatus: previousStatus,
        });
        continue;
      }

      if (parsed.kind === 'invalid') {
        if (matchedRow && !isDuplicate) invalidCells += 1;
        plannedCells.push({
          colIndex: mapping.colIndex,
          mappingKey,
          columnTitle,
          targetColumnId: existingCol?.id ?? null,
          isNewColumn,
          maxPoints,
          rawValue,
          operation: 'invalid',
          previousScore,
          previousStatus,
          nextScore: null,
          nextStatus: 'normal',
          validationReason: parsed.reason,
        });
        continue;
      }

      const nextScore = parsed.kind === 'excused' ? null : parsed.value;
      const nextStatus: GradebookEntryStatus =
        parsed.kind === 'excused' ? 'excused' : 'normal';

      const isSameValue =
        previousStatus === nextStatus &&
        ((previousScore === null && nextScore === null) ||
          (previousScore !== null &&
            nextScore !== null &&
            Math.abs(previousScore - nextScore) < 0.001));

      let operation: CellDiffOperation;
      if (isSameValue) {
        operation = 'unchanged';
        if (matchedRow && !isDuplicate) cellsUnchanged += 1;
      } else if (!hasExistingValue || isNewColumn) {
        operation = 'create';
        if (matchedRow && !isDuplicate) cellsToCreate += 1;
      } else if (importMode === 'fill_empty') {
        operation = 'keep_existing';
        if (matchedRow && !isDuplicate) cellsKeptExisting += 1;
      } else {
        operation = 'overwrite';
        if (matchedRow && !isDuplicate) cellsToOverwrite += 1;
      }

      plannedCells.push({
        colIndex: mapping.colIndex,
        mappingKey,
        columnTitle,
        targetColumnId: existingCol?.id ?? null,
        isNewColumn,
        maxPoints,
        rawValue,
        operation,
        previousScore,
        previousStatus,
        nextScore,
        nextStatus,
      });
    }

    plannedRows.push({
      rowNumber: rawRow.rowNumber,
      rawNim,
      rawEmail,
      rawName,
      matchMethod,
      matchedRow,
      isDuplicate,
      duplicateOfRowNumber,
      outsideActiveSection,
      cells: plannedCells,
    });
  }

  const columnsMapped = activeMappings.filter((m) => m.action === 'map').length;
  const columnsToCreate = activeMappings.filter((m) => m.action === 'create').length;

  return {
    rows: plannedRows,
    activeMappings,
    summary: {
      totalRows: sheet.rows.length,
      matchedStudents,
      unmatchedRows,
      skippedUnmatchedRows,
      duplicateRows,
      crossClassRows,
      columnsMapped,
      columnsToCreate,
      cellsToCreate,
      cellsToOverwrite,
      cellsKeptExisting,
      cellsUnchanged,
      invalidCells,
      totalWrites: cellsToCreate + cellsToOverwrite,
    },
  };
}

// ==========================================
// 7. SKIPPED / ISSUE REPORT CSV BUILDER
// ==========================================
export function formatSkippedImportReportCsv(
  plan: GradebookImportPlan,
  locale: 'id' | 'en' = 'id'
): string {
  const headers =
    locale === 'en'
      ? ['Spreadsheet Row', 'NIM', 'Email', 'Name', 'Column', 'Raw Value', 'Issue']
      : ['Baris File', 'NIM', 'Email', 'Nama', 'Kolom', 'Nilai Asli', 'Keterangan'];

  const lines: string[] = [headers.map((h) => sanitizeCsvCell(h, ',')).join(',')];

  for (const row of plan.rows) {
    if (row.matchMethod === 'unmatched' || row.matchMethod === 'skipped_unmatched') {
      const reason =
        locale === 'en'
          ? 'Unmatched student (NIM/email not found in course)'
          : 'Mahasiswa tidak cocok (NIM/email tidak ditemukan di mata kuliah)';
      lines.push(
        [row.rowNumber, row.rawNim, row.rawEmail, row.rawName, '', '', reason]
          .map((v) => sanitizeCsvCell(v, ','))
          .join(',')
      );
      continue;
    }

    if (row.isDuplicate) {
      const reason =
        locale === 'en'
          ? `Duplicate student row (first seen on row ${row.duplicateOfRowNumber})`
          : `Baris mahasiswa duplikat (sudah muncul di baris ${row.duplicateOfRowNumber})`;
      lines.push(
        [
          row.rowNumber,
          row.rawNim || row.matchedRow?.student.nim || '',
          row.rawEmail || row.matchedRow?.student.email || '',
          row.rawName || row.matchedRow?.student.name || '',
          '',
          '',
          reason,
        ]
          .map((v) => sanitizeCsvCell(v, ','))
          .join(',')
      );
      continue;
    }

    for (const cell of row.cells) {
      if (cell.operation !== 'invalid') continue;
      let reason: string;
      if (cell.validationReason === 'out_of_range') {
        reason =
          locale === 'en'
            ? `Score exceeds max (${cell.maxPoints})`
            : `Nilai melebihi batas maksimal (${cell.maxPoints})`;
      } else if (cell.validationReason === 'negative') {
        reason =
          locale === 'en' ? 'Negative score not allowed' : 'Nilai negatif tidak diizinkan';
      } else {
        reason =
          locale === 'en'
            ? 'Not a valid number or Excused/Izin'
            : 'Bukan angka yang valid atau Izin';
      }
      lines.push(
        [
          row.rowNumber,
          row.matchedRow?.student.nim ?? row.rawNim,
          row.matchedRow?.student.email ?? row.rawEmail,
          row.matchedRow?.student.name ?? row.rawName,
          cell.columnTitle,
          cell.rawValue,
          reason,
        ]
          .map((v) => sanitizeCsvCell(v, ','))
          .join(',')
      );
    }
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
