import crypto from 'crypto';

export const ROSTER_MAX_BATCH_SIZE = 200;
export type RosterLanguage = 'id' | 'en' | 'de';
export type RosterRowStatus = 'created' | 'already_active' | 'invalid' | 'failed';
export type RosterActivationState = 'pending_first_login' | 'active';

export interface RosterRowInput {
  nim?: string;
  name?: string;
  email?: string;
  major?: string;
  language?: string;
  rowIndex?: number;
  /** Optional class name (only honored when a single courseId is targeted). */
  section?: string;
}

export interface NormalizedRosterRow {
  rowIndex: number;
  nim: string;
  lowerNim: string;
  name: string;
  email?: string;
  major?: string;
  language: RosterLanguage;
}

export interface RosterRowResult {
  rowIndex: number;
  nim: string;
  name: string;
  email?: string;
  language: RosterLanguage;
  status: RosterRowStatus;
  studentId?: string;
  activationState?: RosterActivationState;
  oneTimePassword?: string;
  reason?: string;
  /** Class the row was placed in (lecturer/admin only). */
  sectionName?: string;
}

export interface OneTimePasswordCsvRow {
  nim: string;
  name: string;
  email: string;
  oneTimePassword: string;
}

// Unambiguous alphanumeric charset (excludes 0/O, 1/l/I)
const OTP_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const OTP_LOWER = 'abcdefghjkmnpqrstuvwxyz';
const OTP_DIGITS = '23456789';
const OTP_ALL = OTP_UPPER + OTP_LOWER + OTP_DIGITS;

function randomCharFrom(charset: string): string {
  const idx = crypto.randomInt(0, charset.length);
  return charset[idx];
}

/**
 * Cryptographically strong 12-char random one-time password (~70 bits entropy).
 * Never logged or persisted in plaintext.
 */
export function generateOneTimePassword(length = 12): string {
  const targetLen = Math.max(10, length);
  const chars: string[] = [
    randomCharFrom(OTP_UPPER),
    randomCharFrom(OTP_LOWER),
    randomCharFrom(OTP_DIGITS),
  ];
  while (chars.length < targetLen) {
    chars.push(randomCharFrom(OTP_ALL));
  }
  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function normalizeNim(raw: string | undefined | null): string {
  return (raw ?? '').trim();
}

export function normalizeLanguage(raw: string | undefined | null): RosterLanguage {
  const clean = (raw ?? '').trim().toLowerCase();
  if (clean === 'en' || clean === 'de' || clean === 'id') return clean;
  return 'id';
}

export const NIM_REGEX = /^[A-Za-z0-9-]{4,20}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateRosterRow(
  row: RosterRowInput,
  fallbackRowIndex: number
): { ok: true; value: NormalizedRosterRow } | { ok: false; reason: string; nim: string; name: string; language: RosterLanguage; rowIndex: number } {
  const rowIndex = typeof row.rowIndex === 'number' && row.rowIndex > 0 ? row.rowIndex : fallbackRowIndex;
  const nim = normalizeNim(row.nim);
  const name = (row.name ?? '').trim();
  const email = (row.email ?? '').trim().toLowerCase();
  const major = (row.major ?? '').trim();
  const language = normalizeLanguage(row.language);

  if (!nim || !NIM_REGEX.test(nim)) {
    return {
      ok: false,
      rowIndex,
      nim,
      name,
      language,
      reason: 'Invalid NIM format (4–20 alphanumeric or hyphen characters).',
    };
  }

  if (!name || name.length < 2 || name.length > 120) {
    return {
      ok: false,
      rowIndex,
      nim,
      name,
      language,
      reason: 'Student name must be between 2 and 120 characters.',
    };
  }

  if (email && (!EMAIL_REGEX.test(email) || email.length > 160)) {
    return {
      ok: false,
      rowIndex,
      nim,
      name,
      language,
      reason: 'Invalid email address format.',
    };
  }

  if (row.language && !['id', 'en', 'de', ''].includes(row.language.trim().toLowerCase())) {
    return {
      ok: false,
      rowIndex,
      nim,
      name,
      language,
      reason: 'Unsupported language (use id, en, or de).',
    };
  }

  return {
    ok: true,
    value: {
      rowIndex,
      nim,
      lowerNim: nim.toLowerCase(),
      name,
      email: email || undefined,
      major: major || undefined,
      language,
    },
  };
}

export function classifyActivationState(mustChangePassword: boolean): RosterActivationState {
  return mustChangePassword ? 'pending_first_login' : 'active';
}

export function encodeContinuationCursor(nextOffset: number): string {
  return Buffer.from(JSON.stringify({ offset: Math.max(0, Math.floor(nextOffset)) }), 'utf8').toString(
    'base64url'
  );
}

export function decodeContinuationCursor(cursor: string | null | undefined): number {
  if (!cursor || typeof cursor !== 'string') return 0;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      offset?: unknown;
    };
    if (typeof parsed.offset === 'number' && Number.isInteger(parsed.offset) && parsed.offset >= 0) {
      return parsed.offset;
    }
  } catch {
    // ignore malformed cursors
  }
  return 0;
}

export function sliceRosterBatch<T>(
  allRows: T[],
  cursor?: string | null,
  batchSize = ROSTER_MAX_BATCH_SIZE
): {
  batch: T[];
  offset: number;
  nextCursor: string | null;
  hasMore: boolean;
  totalRows: number;
} {
  const safeLimit = Math.min(ROSTER_MAX_BATCH_SIZE, Math.max(1, Math.floor(batchSize)));
  const offset = decodeContinuationCursor(cursor);
  const batch = allRows.slice(offset, offset + safeLimit);
  const nextOffset = offset + batch.length;
  const hasMore = nextOffset < allRows.length;
  return {
    batch,
    offset,
    nextCursor: hasMore ? encodeContinuationCursor(nextOffset) : null,
    hasMore,
    totalRows: allRows.length,
  };
}

function splitDelimitedLine(line: string): string[] {
  // Support tab-separated pastes (Excel/Sheets) or comma/semicolon CSV with basic quoting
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
 * Parses pasted/uploaded CSV or TSV roster text.
 * Supports both:
 *  - 4 columns: NIM, Name, Email (optional), Language (optional)
 *  - 5 columns: NIM, Name, Email (optional), Major (optional), Language (optional)
 */
export function parseRosterText(rawText: string): RosterRowInput[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: RosterRowInput[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i]);
    // Skip header row if first cell looks like "nim" or "student id"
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
    let language = '';

    if (cols.length >= 5) {
      email = third;
      major = fourth;
      language = fifth;
    } else if (cols.length === 4) {
      email = third;
      if (['id', 'en', 'de'].includes(fourth.toLowerCase())) {
        language = fourth;
      } else {
        major = fourth;
      }
    } else if (cols.length === 3) {
      if (['id', 'en', 'de'].includes(third.toLowerCase())) {
        language = third;
      } else {
        email = third;
      }
    }

    parsed.push({
      rowIndex: parsed.length + 1,
      nim,
      name,
      email: email || undefined,
      major: major || undefined,
      language: language || undefined,
    });
  }

  return parsed;
}

/**
 * Escapes CSV cell safely (RFC 4180 + formula-injection neutralization for spreadsheets).
 */
export function escapeCsvCell(value: string, preventFormula = true): string {
  let clean = value ?? '';
  if (preventFormula && /^[=+\-@\t\r]/.test(clean)) {
    clean = `'${clean}`;
  }
  if (/[",\n\r]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function buildOneTimePasswordsCsv(rows: OneTimePasswordCsvRow[]): string {
  const header = 'NIM,Name,Email,OneTimePassword';
  const body = rows.map((r) =>
    [
      escapeCsvCell(r.nim, true),
      escapeCsvCell(r.name, true),
      escapeCsvCell(r.email, true),
      // Alphanumeric generated OTPs never start with formula characters; quote safely without mutating password
      escapeCsvCell(r.oneTimePassword, false),
    ].join(',')
  );
  return [header, ...body].join('\n');
}
