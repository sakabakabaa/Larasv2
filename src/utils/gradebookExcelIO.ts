/**
 * Browser I/O adapter for Gradebook Export & Import (.xlsx and .csv).
 * Uses `read-excel-file/browser` and `write-excel-file/browser` with strict
 * file size, extension, and ZIP magic-byte validation.
 */
import readXlsxFile from 'read-excel-file/browser';
import writeXlsxFile, { type Row, type Sheet } from 'write-excel-file/browser';
import {
  formatExportModelAsCsv,
  MAX_IMPORT_FILE_BYTES,
  normalizeRawMatrix,
  parseCsvToMatrix,
  type ExportSheetModel,
  type ExportTableModel,
  type GradebookExportFormat,
  type ParsedSheet,
} from '../shared/gradebookSpreadsheet';

export type SpreadsheetParseErrorCode =
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'INVALID_XLSX'
  | 'EMPTY_FILE';

export class SpreadsheetParseError extends Error {
  readonly code: SpreadsheetParseErrorCode;
  constructor(code: SpreadsheetParseErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface ParsedWorkbookResult {
  fileName: string;
  fileType: 'xlsx' | 'csv';
  sheets: ParsedSheet[];
}

export function triggerTextDownload(content: string, filename: string, mimeType = 'text/csv;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function buildWriteExcelSheet(model: ExportSheetModel): Sheet<Blob> {
  const headerRow: Row = model.headers.map((header) => ({
    value: header,
    type: String,
    fontWeight: 'bold' as const,
    backgroundColor: '#EEF2FF',
    textColor: '#1E293B',
    bottomBorderStyle: 'thin' as const,
    bottomBorderColor: '#CBD5E1',
    alignVertical: 'center' as const,
    height: 24,
  }));

  const dataRows: Row[] = model.rows.map((row) =>
    row.map((cell) => {
      if (cell.value === null || cell.value === undefined || cell.value === '') {
        return null;
      }
      if (cell.kind === 'number' && typeof cell.value === 'number') {
        return {
          value: cell.value,
          type: Number,
          format: cell.format,
          align: cell.align ?? 'right',
        };
      }
      return {
        value: String(cell.value),
        type: String,
        align: cell.align ?? 'left',
      };
    })
  );

  // Excel worksheet names must be <= 31 chars and cannot contain []:*?/\
  const safeSheetName = model.sheetName
    .replace(/[\[\]:*?/\\]/g, ' ')
    .trim()
    .slice(0, 31) || 'Sheet1';

  return {
    sheet: safeSheetName,
    stickyRowsCount: 1,
    columns: model.colWidths.map((w) => ({ width: w })),
    data: [headerRow, ...dataRows],
  };
}

export async function downloadGradebookExport(
  model: ExportTableModel,
  options: {
    format: GradebookExportFormat;
    filename: string;
    delimiter?: ',' | ';';
    includeBom?: boolean;
  }
): Promise<void> {
  if (options.format === 'csv') {
    const csv = formatExportModelAsCsv(model, {
      delimiter: options.delimiter ?? ',',
      includeBom: options.includeBom ?? true,
    });
    triggerTextDownload(csv, options.filename, 'text/csv;charset=utf-8;');
    return;
  }

  const sheets: Sheet<Blob>[] = [buildWriteExcelSheet(model)];
  if (model.guideSheet) {
    sheets.push(buildWriteExcelSheet(model.guideSheet));
  }

  await writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toFile(options.filename);
}

async function hasZipMagicBytes(file: File): Promise<boolean> {
  try {
    const slice = file.slice(0, 4);
    const buf = await slice.arrayBuffer();
    const bytes = new Uint8Array(buf);
    // Standard ZIP/XLSX local file header: PK\x03\x04
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04
    );
  } catch {
    return false;
  }
}

export async function parseUploadedGradebookFile(file: File): Promise<ParsedWorkbookResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new SpreadsheetParseError(
      'FILE_TOO_LARGE',
      'File exceeds the 5 MB limit.'
    );
  }

  const lowerName = file.name.toLowerCase();
  const isCsv = lowerName.endsWith('.csv') || file.type === 'text/csv';
  const isXlsx =
    lowerName.endsWith('.xlsx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  if (!isCsv && !isXlsx) {
    throw new SpreadsheetParseError(
      'UNSUPPORTED_FORMAT',
      'Only .xlsx and .csv files are supported.'
    );
  }

  if (isCsv) {
    const text = await file.text();
    const matrix = parseCsvToMatrix(text);
    const sheet = normalizeRawMatrix('CSV', matrix);
    if (sheet.headers.length === 0 || sheet.rows.length === 0) {
      throw new SpreadsheetParseError(
        'EMPTY_FILE',
        'No header row or student rows were found in this CSV file.'
      );
    }
    return {
      fileName: file.name,
      fileType: 'csv',
      sheets: [sheet],
    };
  }

  // Validate .xlsx ZIP magic header before parsing
  const validZip = await hasZipMagicBytes(file);
  if (!validZip) {
    throw new SpreadsheetParseError(
      'INVALID_XLSX',
      'This file does not appear to be a valid .xlsx workbook.'
    );
  }

  let rawSheets;
  try {
    rawSheets = await readXlsxFile(file);
  } catch {
    throw new SpreadsheetParseError(
      'INVALID_XLSX',
      'Could not read this .xlsx workbook. Re-save it in Excel or export as CSV and try again.'
    );
  }

  const parsedSheets: ParsedSheet[] = [];
  for (const s of rawSheets) {
    const normalized = normalizeRawMatrix(s.sheet, s.data);
    if (normalized.headers.length > 0 && normalized.rows.length > 0) {
      parsedSheets.push(normalized);
    }
  }

  if (parsedSheets.length === 0) {
    throw new SpreadsheetParseError(
      'EMPTY_FILE',
      'No non-empty worksheets with student rows were found in this workbook.'
    );
  }

  return {
    fileName: file.name,
    fileType: 'xlsx',
    sheets: parsedSheets,
  };
}
