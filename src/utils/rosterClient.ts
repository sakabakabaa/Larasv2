import { LanguageCode } from '../types/lms';

export const ROSTER_BATCH_LIMIT = 200;

export interface ParsedRosterRow {
  rowIndex: number;
  nim: string;
  name: string;
  email?: string;
  major?: string;
  language: LanguageCode;
}

export interface IssuedOtpEntry {
  nim: string;
  name: string;
  email: string;
  oneTimePassword: string;
}

function splitDelimitedLine(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t').map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').trim());
  }
  const delimiter = !line.includes(',') && line.includes(';') ? ';' : ',';
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

/**
 * Parses pasted or uploaded CSV/TSV roster rows.
 * Supports:
 *  - 2–4 columns: NIM, Name, [Email], [Language]
 *  - 5 columns:   NIM, Name, Email, Major, Language
 */
export function parseRosterInputText(rawText: string): ParsedRosterRow[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: ParsedRosterRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i]);
    if (
      i === 0 &&
      cols[0] &&
      ['nim', 'student_id', 'student id', 'id'].includes(cols[0].toLowerCase())
    ) {
      continue;
    }

    const nim = cols[0] ?? '';
    const name = cols[1] ?? '';
    const third = cols[2] ?? '';
    const fourth = cols[3] ?? '';
    const fifth = cols[4] ?? '';

    let email = '';
    let major = '';
    let langRaw = 'id';

    if (cols.length >= 5) {
      email = third;
      major = fourth;
      langRaw = fifth || 'id';
    } else if (cols.length === 4) {
      email = third;
      if (['id', 'en', 'de'].includes(fourth.toLowerCase())) {
        langRaw = fourth;
      } else {
        major = fourth;
      }
    } else if (cols.length === 3) {
      if (['id', 'en', 'de'].includes(third.toLowerCase())) {
        langRaw = third;
      } else {
        email = third;
      }
    }

    const lowerLang = langRaw.trim().toLowerCase();
    const language: LanguageCode =
      lowerLang === 'en' || lowerLang === 'de' ? lowerLang : 'id';

    rows.push({
      rowIndex: rows.length + 1,
      nim,
      name,
      email: email || undefined,
      major: major || undefined,
      language,
    });
  }

  return rows;
}

export function formatRosterRowLine(row: {
  nim: string;
  name: string;
  email?: string;
  language?: LanguageCode;
}): string {
  return [row.nim, row.name, row.email ?? '', row.language ?? 'id'].join(', ');
}

function escapeCsvCell(value: string, preventFormula = true): string {
  let clean = value ?? '';
  if (preventFormula && /^[=+\-@\t\r]/.test(clean)) {
    clean = `'${clean}`;
  }
  if (/[",\n\r]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function buildCredentialsCsv(entries: IssuedOtpEntry[]): string {
  const header = 'NIM,Name,Email,OneTimePassword';
  const lines = entries.map((e) =>
    [
      escapeCsvCell(e.nim, true),
      escapeCsvCell(e.name, true),
      escapeCsvCell(e.email, true),
      escapeCsvCell(e.oneTimePassword, false),
    ].join(',')
  );
  return [header, ...lines].join('\n');
}
