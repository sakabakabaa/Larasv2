import { Type } from '@google/genai';
import { generateTextWithAI } from './aiService.ts';
import {
  ACADEMIC_EVENT_CATEGORIES,
  parseV1TermItem,
  type V1CalendarEventItem,
  type V1CalendarJsonPayload,
  type V1CalendarTermItem,
} from '../src/shared/academicSchedule.ts';
import { isValidIsoDate } from '../src/shared/calendarLayout.ts';

export const MAX_CALENDAR_PDF_BYTES = 12 * 1024 * 1024; // 12 MiB
export const MAX_CALENDAR_PDF_BASE64_CHARS = Math.ceil((MAX_CALENDAR_PDF_BYTES * 4) / 3) + 2048;

const ACADEMIC_CALENDAR_EXTRACT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    sourceLabel: {
      type: Type.STRING,
      description: 'Official document title/number, e.g. Keputusan Rektor UPI Nomor 11/UN40/PK.01/2026.',
    },
    terms: {
      type: Type.ARRAY,
      description: 'Academic terms (Ganjil and Genap semesters) detected in the document.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'e.g. Ganjil 2026/2027' },
          academicYear: { type: Type.STRING, description: 'Strict YYYY/YYYY format, e.g. 2026/2027' },
          semester: { type: Type.STRING, description: 'ganjil or genap' },
          startDate: { type: Type.STRING, description: 'YYYY-MM-DD (Awal Perkuliahan)' },
          endDate: { type: Type.STRING, description: 'YYYY-MM-DD (Akhir UAS or Akhir Perkuliahan)' },
          teachingWeeks: { type: Type.INTEGER, description: 'Default 16' },
        },
        required: ['name', 'academicYear', 'semester', 'startDate', 'endDate'],
      },
    },
    events: {
      type: Type.ARRAY,
      description: 'All dated academic calendar events extracted from the document.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          start: { type: Type.STRING, description: 'Strict YYYY-MM-DD' },
          end: { type: Type.STRING, description: 'Optional strict YYYY-MM-DD if multi-day' },
          category: {
            type: Type.STRING,
            description:
              'One of: national_holiday, collective_leave, term_marker, exam_period, registration, graduation, other',
          },
          academicYear: {
            type: Type.STRING,
            description: 'Optional YYYY/YYYY when event belongs to a specific semester column',
          },
          semester: {
            type: Type.STRING,
            description: 'Optional ganjil or genap when event belongs to a specific semester column',
          },
          note: { type: Type.STRING, description: 'Optional section/context note' },
        },
        required: ['title', 'start', 'category'],
      },
    },
    warnings: {
      type: Type.ARRAY,
      description:
        'List any omitted items without exact dates (e.g. month-only items) or suspected typos corrected from the PDF.',
      items: { type: Type.STRING },
    },
  },
  required: ['terms', 'events'],
};

const ALLOWED_CATEGORY_SET = new Set<string>(ACADEMIC_EVENT_CATEGORIES);

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

export function sanitizeExtractedCalendarPayload(
  parsed: unknown,
  fallbackFileName: string
): { payload: V1CalendarJsonPayload; warnings: string[] } {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error('AI returned an invalid academic calendar JSON structure.'), {
      status: 422,
    });
  }
  const obj = parsed as Record<string, unknown>;
  const warnings: string[] = Array.isArray(obj.warnings)
    ? obj.warnings
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .map((w) => w.trim().slice(0, 300))
        .slice(0, 20)
    : [];

  const sourceLabel =
    typeof obj.sourceLabel === 'string' && obj.sourceLabel.trim()
      ? obj.sourceLabel.trim().slice(0, 200)
      : fallbackFileName.slice(0, 200);

  const validTerms: V1CalendarTermItem[] = [];
  const validTermKeys = new Set<string>();
  const rawTerms = Array.isArray(obj.terms) ? obj.terms.slice(0, 20) : [];
  for (const rawTerm of rawTerms) {
    const check = parseV1TermItem(rawTerm);
    if (check.status === 'ready') {
      const key = `${check.term.academicYear}::${check.term.semester}`;
      if (!validTermKeys.has(key)) {
        validTermKeys.add(key);
        validTerms.push({
          name: check.term.name,
          academicYear: check.term.academicYear,
          semester: check.term.semester,
          startDate: check.term.startDate,
          endDate: check.term.endDate,
          teachingWeeks: check.term.teachingWeeks,
        });
      }
    } else {
      warnings.push(`Skipped invalid extracted term: ${check.reason}`);
    }
  }

  const rawEvents = Array.isArray(obj.events) ? obj.events.slice(0, 500) : [];
  const cleanEvents: V1CalendarEventItem[] = [];

  for (const rawEv of rawEvents) {
    if (!rawEv || typeof rawEv !== 'object' || Array.isArray(rawEv)) continue;
    const item = rawEv as Record<string, unknown>;
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 200) : '';
    const start = typeof item.start === 'string' ? item.start.trim() : '';
    if (!title || !isValidIsoDate(start)) continue;

    let end: string | undefined;
    if (typeof item.end === 'string' && item.end.trim()) {
      const candidateEnd = item.end.trim();
      if (isValidIsoDate(candidateEnd) && candidateEnd > start) {
        end = candidateEnd;
      }
    }

    const rawCat = typeof item.category === 'string' ? item.category.trim().toLowerCase() : '';
    const category = ALLOWED_CATEGORY_SET.has(rawCat) ? rawCat : 'term_marker';

    const note =
      typeof item.note === 'string' && item.note.trim()
        ? item.note.trim().slice(0, 1000)
        : undefined;

    let academicYear: string | undefined;
    let semester: string | undefined;
    if (
      typeof item.academicYear === 'string' &&
      typeof item.semester === 'string' &&
      item.academicYear.trim() &&
      item.semester.trim()
    ) {
      const yr = item.academicYear.trim();
      const sem = item.semester.trim().toLowerCase();
      if ((sem === 'ganjil' || sem === 'genap') && validTermKeys.has(`${yr}::${sem}`)) {
        academicYear = yr;
        semester = sem;
      }
    }

    cleanEvents.push({
      title,
      start,
      ...(end ? { end } : {}),
      category,
      ...(academicYear && semester ? { academicYear, semester } : {}),
      ...(note ? { note } : {}),
    });
  }

  const allStarts = cleanEvents.map((e) => e.start!).filter(isValidIsoDate).sort();
  const allEnds = cleanEvents
    .map((e) => e.end ?? e.start!)
    .filter(isValidIsoDate)
    .sort();

  const payload: V1CalendarJsonPayload = {
    ...(allStarts.length > 0 && allEnds.length > 0
      ? { range: { start: allStarts[0], end: allEnds[allEnds.length - 1] } }
      : {}),
    sources: [{ label: sourceLabel }],
    ...(validTerms.length > 0 ? { terms: validTerms } : {}),
    events: cleanEvents,
  };

  return { payload, warnings: warnings.slice(0, 20) };
}

export async function extractAcademicCalendarFromPdf(params: {
  adminId: string;
  fileName: string;
  mimeType?: string;
  contentBase64: string;
  signal?: AbortSignal;
}): Promise<{
  payload: V1CalendarJsonPayload;
  warnings: string[];
  modelUsed: string;
}> {
  const base64Clean = (params.contentBase64 ?? '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!base64Clean) {
    throw Object.assign(new Error('Provide contentBase64 for PDF calendar extraction.'), {
      status: 400,
    });
  }

  const buf = Buffer.from(base64Clean, 'base64');
  if (buf.byteLength === 0 || buf.byteLength > MAX_CALENDAR_PDF_BYTES) {
    throw Object.assign(new Error('Uploaded file is empty or exceeds the 12 MiB limit.'), {
      status: 400,
    });
  }

  const mime = (params.mimeType ?? '').toLowerCase().trim();
  const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
  const isPdf =
    normalizedMime === 'application/pdf' || /\.pdf$/i.test(params.fileName);
  const isImage =
    normalizedMime === 'image/png' ||
    normalizedMime === 'image/jpeg' ||
    normalizedMime === 'image/webp';

  if (!isPdf && !isImage) {
    throw Object.assign(
      new Error('Unsupported file type. Upload a PDF, PNG, JPEG, or WebP academic calendar.'),
      { status: 400 }
    );
  }

  const effectiveMime = isPdf ? 'application/pdf' : normalizedMime;

  const systemInstruction = [
    'You are an expert university registrar assistant extracting structured Academic Calendar data from an official PDF/image (such as an Indonesian university SK Rektor Kalender Akademik).',
    'Rules:',
    '1. Convert all dates (including Indonesian months Januari, Februari, Maret, April, Mei, Juni, Juli, Agustus, September, Oktober, November, Desember) to strict ISO format YYYY-MM-DD.',
    '2. Detect Academic Terms (semesters) in `terms`: for each regular semester (ganjil / genap) in the academic year (strict YYYY/YYYY format, e.g. 2026/2027), set `startDate` to Awal Perkuliahan and `endDate` to the end of Ujian Akhir Semester (UAS) or Akhir Perkuliahan, with `teachingWeeks: 16`.',
    '3. Extract EVERY dated row across all pages and columns (both Ganjil and Genap columns, plus Semester Antara/Padat, Wisuda, Dies Natalis, National Holidays).',
    '4. For events belonging to the Ganjil or Genap column of a detected term, include `academicYear` and `semester` ("ganjil" or "genap"). For cross-semester/global items (Wisuda, Dies Natalis, Semester Antara, National Holidays, Collective Leave), omit `academicYear` and `semester`.',
    '5. Category mapping:',
    '   - Use `"exam_period"` ONLY for regular semester UTS (Ujian Tengah Semester) and UAS (Ujian Akhir Semester) exam windows, and include "UTS" or "UAS" in the title.',
    '   - Use `"registration"` for Penerimaan Mahasiswa, Pembayaran UKT, Verifikasi Data, IRS/KRS/Perwalian, PRS, Cuti Akademik, and Semester Antara registration/payment.',
    '   - Use `"graduation"` for Wisuda.',
    '   - Use `"national_holiday"` for Hari Libur Nasional and `"collective_leave"` for Cuti Bersama.',
    '   - Use `"term_marker"` for Awal/Akhir Perkuliahan, P3K, P3NK, KKN/P2MB, Kuliah Umum, Pemeriksaan/Pemasukan Nilai, Remedial/Ujian Ulang, and Semester Antara teaching/exam dates.',
    '   - Use `"other"` for Dies Natalis or ceremonial events.',
    '6. NEVER invent exact days for month-only items (e.g. "April, Juli, dan November 2026"); omit them from `events` and note them in `warnings`.',
    '7. If a date contains an obvious year typo in the PDF (e.g. end date printed as 2027 when the rest of that section is Dec 2026), normalize it and add a brief note in `warnings`.',
    '8. Keep titles concise, distinct, and clear (include "(Ganjil)" / "(Genap)" or section prefix when the same label appears in multiple rows/columns).',
  ].join('\n');

  const result = await generateTextWithAI(
    {
      feature: 'rpsAndActivity',
      lecturerId: params.adminId,
      signal: params.signal,
      maxOutputTokens: 16384,
      jsonSchema: ACADEMIC_CALENDAR_EXTRACT_SCHEMA,
      systemInstruction,
      prompt: `Extract all academic terms and dated calendar events from "${params.fileName}" into the JSON schema.`,
      inlineAudioOrImage: {
        mimeType: effectiveMime,
        data: base64Clean,
      },
    },
    { timeoutMs: 90_000 }
  );

  const cleaned = stripCodeFences(result.text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw Object.assign(
      new Error('AI could not parse the academic calendar PDF into valid JSON. Try again or upload a clearer PDF.'),
      { status: 422 }
    );
  }

  const sanitized = sanitizeExtractedCalendarPayload(parsed, params.fileName);
  if (sanitized.payload.events.length === 0 && (sanitized.payload.terms?.length ?? 0) === 0) {
    throw Object.assign(
      new Error('No dated academic calendar events or semesters were detected in this file.'),
      { status: 422 }
    );
  }

  return {
    payload: sanitized.payload,
    warnings: sanitized.warnings,
    modelUsed: result.modelUsed,
  };
}
