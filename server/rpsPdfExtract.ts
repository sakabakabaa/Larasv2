import { generateTextWithAI } from './aiService.ts';
import { normalizeRpsPlanPayload } from './rpsPlanPayload.ts';
import { validateRpsSections } from './rpsDiff.ts';
import { isValidIsoDate } from '../src/shared/calendarLayout.ts';
import type {
  AssessmentComponent,
  AssessmentDetails,
  CPLOutcome,
  CPMKOutcome,
  CourseDetails,
  CourseSection,
  RpsPlan,
  SectionDetails,
  SpecialWeek,
  SubCPMKOutcome,
  WorkloadDetails,
} from '../src/types/lms.ts';
import type { CreateCourseWithRpsActionPayload } from '../src/shared/lecturerAssistant.ts';

export const ALLOWED_RPS_PDF_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

// Keep raw bytes under 10 MB so base64 JSON stays safely within Express's 15 MB limit.
export const MAX_RPS_PDF_BYTES = 10 * 1024 * 1024;

export interface RpsPdfExtractionResult {
  payload: CreateCourseWithRpsActionPayload;
  modelUsed: string;
  providerName: string;
  warnings: string[];
}

export function normalizeArabicIndicDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

export function normalizeExtractedDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = normalizeArabicIndicDigits(raw).trim();
  if (!cleaned) return undefined;

  // YYYY-MM-DD (optionally followed by time)
  const isoMatch = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    if (isValidIsoDate(candidate)) return candidate;
  }

  // DD-MM-YYYY or DD/MM/YYYY (optionally followed by time, common in UPI RPS "Waktu Akses")
  const dmyMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const candidate = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    if (isValidIsoDate(candidate)) return candidate;
  }

  return undefined;
}

function cleanText(raw: unknown, maxLen = 4000): string {
  if (typeof raw !== 'string') return '';
  return normalizeArabicIndicDigits(raw).trim().slice(0, maxLen);
}

function parseOptionalNumber(raw: unknown, min: number, max: number): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string'
        ? Number(normalizeArabicIndicDigits(raw).replace(',', '.').replace(/[^0-9.-]/g, ''))
        : NaN;
  if (!Number.isFinite(num)) return null;
  if (num < min || num > max) return null;
  return num;
}

function parseOptionalInt(raw: unknown, min: number, max: number): number | null {
  const num = parseOptionalNumber(raw, min, max);
  if (num === null) return null;
  return Math.round(num);
}

function buildCodeLookup(codes: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const code of codes) {
    const trimmed = code.trim();
    if (!trimmed) continue;
    map.set(trimmed.toLowerCase(), trimmed);
    map.set(trimmed.toLowerCase().replace(/[\s_-]+/g, ''), trimmed);
  }
  return map;
}

function resolveKnownCode(raw: unknown, lookup: Map<string, string>): string | null {
  const value = cleanText(raw, 100);
  if (!value) return null;
  return (
    lookup.get(value.toLowerCase()) ??
    lookup.get(value.toLowerCase().replace(/[\s_-]+/g, '')) ??
    null
  );
}

function resolveKnownCodeList(raw: unknown, lookup: Map<string, string>): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const resolved = resolveKnownCode(item, lookup);
    if (resolved && !out.includes(resolved)) out.push(resolved);
  }
  return out;
}

const RPS_PDF_EXTRACT_SCHEMA = {
  type: 'object',
  properties: {
    code: {
      type: 'string',
      description: 'Official course code (Kode Mata Kuliah), e.g. JR246, KU101.',
    },
    title: {
      type: 'string',
      description: 'Official course title (Nama Mata Kuliah), e.g. SCHREIBEN A2.',
    },
    curriculumSemester: {
      type: 'integer',
      description: 'Curriculum semester number (1 to 8) if specified in Identitas Mata Kuliah.',
    },
    credits: {
      type: 'number',
      description: 'Course credits (SKS / Bobot SKS), e.g. 2, 3, or 4.',
    },
    scheduleLabel: {
      type: 'string',
      description: 'Optional schedule label if present (otherwise empty string).',
    },
    room: {
      type: 'string',
      description: 'Optional classroom/room if present (otherwise empty string).',
    },
    cplOutcomes: {
      type: 'array',
      description: 'All CPL (Capaian Pembelajaran Lulusan) items listed in the RPS.',
      items: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'e.g. CPL-1, CPL-2' },
          description: { type: 'string' },
        },
        required: ['code', 'description'],
      },
    },
    cpmkOutcomes: {
      type: 'array',
      description: 'All CPMK (Capaian Pembelajaran Mata Kuliah) items.',
      items: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'e.g. CPMK-1, CPMK-2' },
          cplCode: { type: 'string', description: 'Mapped CPL code, e.g. CPL-1' },
          description: { type: 'string' },
          taxonomy: {
            type: 'integer',
            description: 'Bloom taxonomy level (1-6) if listed in TAKSONOMI column.',
          },
          weight: {
            type: 'number',
            description: 'Percentage weight (0-100) if listed in Bobot column.',
          },
          criteria: {
            type: 'string',
            description: 'Achievement criteria (KRITERIA PENCAPAIAN CPMK).',
          },
        },
        required: ['code', 'description'],
      },
    },
    subCpmkOutcomes: {
      type: 'array',
      description: 'All Sub-CPMK items with their parent CPMK code.',
      items: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'e.g. 1.1, 1.2, 2.1, Sub-CPMK 1.1' },
          cpmkCode: { type: 'string', description: 'Parent CPMK code, e.g. CPMK-1' },
          description: { type: 'string' },
        },
        required: ['code', 'description'],
      },
    },
    sections: {
      type: 'array',
      description: 'All weekly meeting rows (typically Minggu 1 through Minggu 16, including UTS and UAS).',
      items: {
        type: 'object',
        properties: {
          week: { type: 'integer', description: 'Meeting/week number (1-24).' },
          title: { type: 'string', description: 'Short weekly title (e.g. Pertemuan 1: ... or UTS / UAS).' },
          topic: { type: 'string', description: 'Main topic or material for this meeting.' },
          specialWeek: {
            type: 'string',
            enum: ['normal', 'uts', 'uas', 'khusus'],
            description: 'Use "uts" for Midterm/UTS week, "uas" for Final/UAS week, "normal" otherwise.',
          },
          date: {
            type: 'string',
            description: 'ISO date YYYY-MM-DD converted from Waktu Akses or tanggal if present.',
          },
          cpmkCodes: {
            type: 'array',
            items: { type: 'string' },
            description: 'CPMK codes covered in this week.',
          },
          subCpmkCodes: {
            type: 'array',
            items: { type: 'string' },
            description: 'Sub-CPMK codes covered in this week.',
          },
          assessmentCodes: {
            type: 'array',
            items: { type: 'string' },
            description: 'Matching assessment component codes from assessmentComponents if applicable.',
          },
          learningActivity: {
            type: 'string',
            description: 'Concise summary of learning activities (synchronous + asynchronous).',
          },
          assessmentNote: {
            type: 'string',
            description: 'Assessment method and weight summary (e.g. Portofolio (5%), UTS (15%)).',
          },
          details: {
            type: 'object',
            properties: {
              objectives: { type: 'string' },
              learningIndicator: { type: 'string' },
              learningMaterial: { type: 'string' },
              duration: { type: 'string' },
              synchronousMethod: { type: 'string' },
              asynchronousMethod: { type: 'string' },
              assessmentMethod: { type: 'string' },
              assessmentWeight: { type: 'number' },
              references: { type: 'string' },
            },
          },
        },
        required: ['week', 'title', 'topic'],
      },
    },
    assessmentComponents: {
      type: 'array',
      description:
        'Assessment components (kind: "component", e.g. UTS, UAS, Portofolio, Pilihan Berganda) and detailed assignment/project designs like Rancangan Tugas Kolaboratif (kind: "task").',
      items: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'Short unique code, e.g. COMP-1, UTS, UAS, TASK-1' },
          title: { type: 'string' },
          kind: { type: 'string', enum: ['component', 'task'] },
          componentType: {
            type: 'string',
            description: 'e.g. UTS, UAS, Portofolio, Pilihan Berganda, Tugas Kolaboratif',
          },
          weight: { type: 'number', description: 'Weight percentage (0-100) if stated.' },
          subCpmkCodes: { type: 'array', items: { type: 'string' } },
          details: {
            type: 'object',
            properties: {
              description: { type: 'string' },
              objectives: { type: 'string' },
              schedule: { type: 'string' },
              groupInfo: { type: 'string' },
              method: { type: 'string' },
              subCpmkNote: { type: 'string' },
              steps: { type: 'string' },
              outputs: { type: 'string' },
              indicators: { type: 'string' },
              notes: { type: 'string' },
            },
          },
        },
        required: ['code', 'title', 'kind'],
      },
    },
    courseDetails: {
      type: 'object',
      properties: {
        credits: { type: 'number' },
        prerequisites: { type: 'string' },
        courseGroup: { type: 'string' },
        academicYear: { type: 'string' },
        publishedAt: { type: 'string' },
        description: { type: 'string' },
        syllabus: { type: 'string', description: 'Consolidated Materi Perkuliahan list.' },
        strategies: { type: 'string' },
        demonstrableOutcomes: { type: 'string', description: 'Hasil Belajar / Demonstrable outcomes.' },
        learningSteps: { type: 'string', description: 'Langkah Pembelajaran.' },
        references: { type: 'string', description: 'Numbered list of Referensi / Pustaka.' },
        assessmentNotes: { type: 'string' },
        reviewerName: { type: 'string', description: 'TPK / Reviewer / Validator name.' },
        approverName: { type: 'string', description: 'Kaprodi / Approver name.' },
        workload: {
          type: 'object',
          properties: {
            lecture: { type: 'number' },
            tutorial: { type: 'number' },
            practice: { type: 'number' },
            independent: { type: 'number' },
            total: { type: 'number', description: 'Total workload hours (e.g. 180).' },
            ideal: { type: 'number', description: 'Ideal workload hours (e.g. 180).' },
            breakdown: { type: 'string', description: 'Summary of learning vs assessment minutes/hours.' },
          },
        },
      },
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
      description: 'Any ambiguities, missing fields, or formatting issues noticed in the PDF.',
    },
  },
  required: ['code', 'title', 'sections'],
};

const SYSTEM_INSTRUCTION = `You are an expert Indonesian university curriculum analyst extracting a complete RPS (Rencana Pembelajaran Semester) document into structured JSON for the LARAS LMS.

Extraction rules:
1. Extract EVERY section of the RPS faithfully — do not summarize away weeks, CPLs, CPMKs, Sub-CPMKs, or collaborative task rubrics.
2. Course Identity:
   - Extract exact course code (Kode Mata Kuliah, e.g. JR246), course title (Nama Mata Kuliah, e.g. SCHREIBEN A2), credits (SKS), curriculumSemester (1-8), prerequisites (Pra-Syarat), courseGroup (Kelompok Mata Kuliah), publishedAt (Tanggal Terbit), reviewerName (TPK / Penelaah), and approverName (Kaprodi / Pengesah).
3. Outcomes (CPL, CPMK, Sub-CPMK):
   - Use clean consistent codes: CPL-1..CPL-N, CPMK-1..CPMK-N, and Sub-CPMK codes exactly as numbered in the document (e.g. 1.1, 1.2, 2.1, ..., 8.1).
   - Preserve CPMK cplCode, Bloom taxonomy integer (1-6), weight (%), and criteria (Kriteria Pencapaian CPMK).
   - Preserve Sub-CPMK cpmkCode links cleanly.
4. Weekly Plan (sections):
   - Extract ALL meetings (typically Minggu 1 through Minggu 16).
   - Mark UTS week with specialWeek="uts" and UAS week with specialWeek="uas"; all normal teaching weeks use specialWeek="normal".
   - Convert any DD-MM-YYYY or DD/MM/YYYY dates (such as "Waktu Akses: 08-04-2026 08:40") into ISO YYYY-MM-DD ("2026-04-08").
   - Populate details: learningIndicator, learningMaterial, duration, synchronousMethod, asynchronousMethod, assessmentMethod, assessmentWeight, references.
   - Normalize any Arabic-Indic numerals (٠١٢٣٤٥٦٧٨٩) into standard Western digits (0-9).
5. Assessments & Collaborative Tasks (assessmentComponents):
   - Include summary grading components (kind="component", e.g. UTS, UAS, Portofolio, Pilihan Berganda) with their weights.
   - Include every Rancangan Tugas / Tugas Kolaboratif / Proyek (kind="task") with full details: description, method, subCpmkNote, steps, outputs, indicators (criteria + rubric weights), schedule, and notes.
6. Workload (courseDetails.workload):
   - Extract total hours, ideal hours, and breakdown text (e.g. Pembelajaran 4940 menit / 82.3 jam + Penilaian 5860 menit / 97.7 jam = 10800 menit / 180 jam).
7. Keep original Indonesian/German/English terminology from the document. Never invent weeks or outcomes not present in the document.`;

export function sanitizeExtractedCourseRpsPayload(
  raw: Record<string, unknown>,
  sourceFileName?: string
): { payload: CreateCourseWithRpsActionPayload; warnings: string[] } {
  const warnings: string[] = [];
  if (Array.isArray(raw.warnings)) {
    for (const w of raw.warnings) {
      const text = cleanText(w, 400);
      if (text) warnings.push(text);
    }
  }

  // 1. Course identity
  const fallbackBaseName = sourceFileName
    ? sourceFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
    : '';
  const rawCode = cleanText(raw.code, 24).toUpperCase().replace(/\s+/g, '');
  const code = rawCode || 'NEW101';
  if (!rawCode) {
    warnings.push('Kode mata kuliah tidak terdeteksi otomatis; gunakan Quick Edit untuk menyesuaikannya.');
  }

  const rawTitle = cleanText(raw.title, 180);
  const title = rawTitle || fallbackBaseName || 'Mata Kuliah Baru';
  if (!rawTitle) {
    warnings.push('Nama mata kuliah tidak terdeteksi otomatis; gunakan Quick Edit untuk menyesuaikannya.');
  }

  const curriculumSemester = parseOptionalInt(raw.curriculumSemester, 1, 8);
  const rawDetailsObj =
    raw.courseDetails && typeof raw.courseDetails === 'object' && !Array.isArray(raw.courseDetails)
      ? (raw.courseDetails as Record<string, unknown>)
      : {};
  const credits =
    parseOptionalNumber(raw.credits, 0, 40) ??
    parseOptionalNumber(rawDetailsObj.credits, 0, 40);
  const scheduleLabel = cleanText(raw.scheduleLabel, 120) || undefined;
  const room = cleanText(raw.room, 120) || undefined;

  // 2. CPL outcomes
  const cplOutcomes: CPLOutcome[] = [];
  const seenCpl = new Set<string>();
  if (Array.isArray(raw.cplOutcomes)) {
    for (let i = 0; i < raw.cplOutcomes.length; i++) {
      const item = raw.cplOutcomes[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const itemCode = cleanText(rec.code, 100) || `CPL-${i + 1}`;
      if (seenCpl.has(itemCode)) continue;
      seenCpl.add(itemCode);
      cplOutcomes.push({
        code: itemCode,
        description: cleanText(rec.description, 2000),
      });
    }
  }
  const cplLookup = buildCodeLookup(cplOutcomes.map((c) => c.code));

  // 3. CPMK outcomes
  const cpmkOutcomes: CPMKOutcome[] = [];
  const seenCpmk = new Set<string>();
  if (Array.isArray(raw.cpmkOutcomes)) {
    for (let i = 0; i < raw.cpmkOutcomes.length; i++) {
      const item = raw.cpmkOutcomes[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const itemCode = cleanText(rec.code, 100) || `CPMK-${i + 1}`;
      if (seenCpmk.has(itemCode)) continue;
      seenCpmk.add(itemCode);
      const resolvedCpl = resolveKnownCode(rec.cplCode, cplLookup) ?? '';
      const taxonomy = parseOptionalInt(rec.taxonomy, 1, 6);
      const weight = parseOptionalNumber(rec.weight, 0, 100);
      const criteria = cleanText(rec.criteria, 4000);
      const out: CPMKOutcome = {
        code: itemCode,
        cplCode: resolvedCpl,
        description: cleanText(rec.description, 2000),
        linkedSectionIds: [],
      };
      if (taxonomy !== null) out.taxonomy = taxonomy;
      if (weight !== null) out.weight = weight;
      if (criteria) out.criteria = criteria;
      cpmkOutcomes.push(out);
    }
  }
  const cpmkLookup = buildCodeLookup(cpmkOutcomes.map((c) => c.code));

  // 4. Sub-CPMK outcomes
  const subCpmkOutcomes: SubCPMKOutcome[] = [];
  const seenSub = new Set<string>();
  const subToCpmk = new Map<string, string>();
  if (Array.isArray(raw.subCpmkOutcomes)) {
    for (let i = 0; i < raw.subCpmkOutcomes.length; i++) {
      const item = raw.subCpmkOutcomes[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const itemCode = cleanText(rec.code, 100) || `Sub-${i + 1}`;
      if (seenSub.has(itemCode)) continue;
      seenSub.add(itemCode);
      let resolvedCpmk = resolveKnownCode(rec.cpmkCode, cpmkLookup) ?? '';
      // Fallback: if code is "1.2" and "CPMK-1" exists, link automatically
      if (!resolvedCpmk) {
        const prefixMatch = itemCode.match(/^(\d+)\./);
        if (prefixMatch) {
          resolvedCpmk = resolveKnownCode(`CPMK-${prefixMatch[1]}`, cpmkLookup) ?? '';
        }
      }
      subCpmkOutcomes.push({
        code: itemCode,
        cpmkCode: resolvedCpmk,
        description: cleanText(rec.description, 2000),
      });
      if (resolvedCpmk) subToCpmk.set(itemCode, resolvedCpmk);
    }
  }
  const subLookup = buildCodeLookup(subCpmkOutcomes.map((s) => s.code));

  // 5. Assessment components & collaborative tasks
  const assessmentComponents: AssessmentComponent[] = [];
  const seenAss = new Set<string>();
  if (Array.isArray(raw.assessmentComponents)) {
    for (let i = 0; i < raw.assessmentComponents.length; i++) {
      const item = raw.assessmentComponents[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const kind: 'component' | 'task' = rec.kind === 'task' ? 'task' : 'component';
      const itemCode =
        cleanText(rec.code, 100) || `${kind === 'task' ? 'TASK' : 'COMP'}-${i + 1}`;
      if (seenAss.has(itemCode)) continue;
      seenAss.add(itemCode);

      const weight = parseOptionalNumber(rec.weight, 0, 100);
      const bonusMax = parseOptionalNumber(rec.bonusMax, 0, 100);
      const componentType = cleanText(rec.componentType, 100);
      const subCpmkCodes = resolveKnownCodeList(rec.subCpmkCodes, subLookup);

      let details: AssessmentDetails | undefined;
      if (rec.details && typeof rec.details === 'object' && !Array.isArray(rec.details)) {
        const dRec = rec.details as Record<string, unknown>;
        const dOut: AssessmentDetails = {};
        const detailKeys: Array<keyof AssessmentDetails> = [
          'description',
          'objectives',
          'schedule',
          'groupInfo',
          'method',
          'subCpmkNote',
          'steps',
          'outputs',
          'indicators',
          'notes',
        ];
        for (const k of detailKeys) {
          const val = cleanText(dRec[k], 4000);
          if (val) dOut[k] = val;
        }
        if (Object.keys(dOut).length > 0) details = dOut;
      }

      const comp: AssessmentComponent = {
        code: itemCode,
        title: cleanText(rec.title, 500) || itemCode,
        weight,
        kind,
      };
      if (componentType) comp.componentType = componentType;
      if (bonusMax !== null) comp.bonusMax = bonusMax;
      if (subCpmkCodes.length > 0) comp.subCpmkCodes = subCpmkCodes;
      if (details) comp.details = details;
      assessmentComponents.push(comp);
    }
  }
  const assessmentLookup = buildCodeLookup(assessmentComponents.map((a) => a.code));

  // 6. Weekly sections
  const sections: CourseSection[] = [];
  const seenWeeks = new Set<number>();
  if (Array.isArray(raw.sections)) {
    for (let i = 0; i < raw.sections.length; i++) {
      const item = raw.sections[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const week = parseOptionalInt(rec.week, 1, 30) ?? i + 1;
      if (seenWeeks.has(week)) continue;
      seenWeeks.add(week);

      const secId = `sec-rps-w${week}`;
      const rawSpecial = cleanText(rec.specialWeek, 20).toLowerCase();
      const rawTitleText = cleanText(rec.title, 200);
      const rawTopicText = cleanText(rec.topic, 400);
      let specialWeek: SpecialWeek = 'normal';
      if (rawSpecial === 'uts' || rawSpecial === 'uas' || rawSpecial === 'khusus') {
        specialWeek = rawSpecial;
      } else if (/\buts\b|ujian tengah semester|midterm/i.test(`${rawTitleText} ${rawTopicText}`)) {
        specialWeek = 'uts';
      } else if (/\buas\b|ujian akhir semester|final exam/i.test(`${rawTitleText} ${rawTopicText}`)) {
        specialWeek = 'uas';
      }

      const subCpmkCodes = resolveKnownCodeList(rec.subCpmkCodes, subLookup);
      const cpmkCodes = resolveKnownCodeList(rec.cpmkCodes, cpmkLookup);
      for (const sc of subCpmkCodes) {
        const parent = subToCpmk.get(sc);
        if (parent && !cpmkCodes.includes(parent)) cpmkCodes.push(parent);
      }
      const assessmentCodes = resolveKnownCodeList(rec.assessmentCodes, assessmentLookup);

      let details: SectionDetails | undefined;
      if (rec.details && typeof rec.details === 'object' && !Array.isArray(rec.details)) {
        const dRec = rec.details as Record<string, unknown>;
        const dOut: SectionDetails = {};
        const detailKeys = [
          'objectives',
          'learningIndicator',
          'learningMaterial',
          'duration',
          'synchronousMethod',
          'asynchronousMethod',
          'assessmentMethod',
          'references',
        ] as const;
        for (const k of detailKeys) {
          const val = cleanText(dRec[k], 4000);
          if (val) dOut[k] = val;
        }
        const weight = parseOptionalNumber(dRec.assessmentWeight, 0, 100);
        if (weight !== null) dOut.assessmentWeight = weight;
        if (Object.keys(dOut).length > 0) details = dOut;
      }

      const isoDate = normalizeExtractedDate(rec.date);
      const learningActivity =
        cleanText(rec.learningActivity, 1000) ||
        [details?.synchronousMethod, details?.asynchronousMethod].filter(Boolean).join(' · ').slice(0, 1000);
      const assessmentNote =
        cleanText(rec.assessmentNote, 1000) ||
        [
          details?.assessmentMethod,
          details?.assessmentWeight !== undefined ? `${details.assessmentWeight}%` : '',
        ]
          .filter(Boolean)
          .join(' · ')
          .slice(0, 1000);

      const section: CourseSection = {
        id: secId,
        week,
        title:
          rawTitleText ||
          (specialWeek === 'uts'
            ? 'Ujian Tengah Semester (UTS)'
            : specialWeek === 'uas'
              ? 'Ujian Akhir Semester (UAS)'
              : `Pertemuan ${week}`),
        topic: rawTopicText || details?.learningMaterial || rawTitleText || `Pertemuan ${week}`,
        cpmkCodes,
        learningActivity,
        assessmentNote,
      };
      if (subCpmkCodes.length > 0) section.subCpmkCodes = subCpmkCodes;
      if (assessmentCodes.length > 0) section.assessmentCodes = assessmentCodes;
      if (specialWeek !== 'normal') section.specialWeek = specialWeek;
      if (isoDate) section.date = isoDate;
      if (details) section.details = details;
      sections.push(section);
    }
  }
  sections.sort((a, b) => a.week - b.week);

  if (sections.length === 0) {
    warnings.push('Belum ada rincian pertemuan mingguan yang terdeteksi dari dokumen.');
    sections.push({
      id: 'sec-rps-w1',
      week: 1,
      title: 'Pertemuan 1',
      topic: title,
      cpmkCodes: cpmkOutcomes[0] ? [cpmkOutcomes[0].code] : [],
      learningActivity: '',
      assessmentNote: '',
    });
  }

  // Back-link CPMK linkedSectionIds from sections
  const cpmkByCode = new Map(cpmkOutcomes.map((c) => [c.code, c]));
  for (const sec of sections) {
    for (const cpmkCode of sec.cpmkCodes) {
      const target = cpmkByCode.get(cpmkCode);
      if (target && !target.linkedSectionIds.includes(sec.id)) {
        target.linkedSectionIds.push(sec.id);
      }
    }
  }

  // 7. Course details & workload
  const courseDetails: CourseDetails = {};
  const courseDetailTextKeys = [
    'prerequisites',
    'courseGroup',
    'academicYear',
    'publishedAt',
    'description',
    'syllabus',
    'strategies',
    'references',
    'demonstrableOutcomes',
    'learningSteps',
    'assessmentNotes',
    'reviewerName',
    'approverName',
  ] as const;
  for (const k of courseDetailTextKeys) {
    const val = cleanText(rawDetailsObj[k], 10000);
    if (val) courseDetails[k] = val;
  }
  if (credits !== null) {
    courseDetails.credits = credits;
  }
  if (
    rawDetailsObj.workload &&
    typeof rawDetailsObj.workload === 'object' &&
    !Array.isArray(rawDetailsObj.workload)
  ) {
    const wRec = rawDetailsObj.workload as Record<string, unknown>;
    const workload: WorkloadDetails = {};
    const numKeys = ['lecture', 'tutorial', 'practice', 'independent', 'total', 'ideal'] as const;
    for (const k of numKeys) {
      const n = parseOptionalNumber(wRec[k], 0, 100000);
      if (n !== null) workload[k] = n;
    }
    const breakdown = cleanText(wRec.breakdown, 10000);
    if (breakdown) workload.breakdown = breakdown;
    if (Object.keys(workload).length > 0) courseDetails.workload = workload;
  }

  const candidatePlan: RpsPlan = {
    cplOutcomes,
    cpmkOutcomes,
    subCpmkOutcomes,
    sections,
    assessmentComponents,
    courseDetails,
  };

  // Validate against canonical RPS plan normalizer so persistence is guaranteed to succeed
  const normalized = normalizeRpsPlanPayload(candidatePlan, (secs) =>
    validateRpsSections(secs, { allowEmptyTitle: true })
  );
  if (!normalized.ok) {
    throw new Error(`RPS normalization failed: ${normalized.error}`);
  }

  const payload: CreateCourseWithRpsActionPayload = {
    code,
    title,
    ...(curriculumSemester !== null ? { curriculumSemester } : {}),
    ...(credits !== null ? { credits } : {}),
    ...(scheduleLabel ? { scheduleLabel } : {}),
    ...(room ? { room } : {}),
    ...(sourceFileName ? { sourceFileName } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
    plan: normalized.value,
  };

  return { payload, warnings };
}

export function formatExtractedRpsSummaryMarkdown(
  payload: CreateCourseWithRpsActionPayload,
  warnings: string[]
): string {
  const { plan } = payload;
  const utsWeek = plan.sections.find((s) => s.specialWeek === 'uts')?.week;
  const uasWeek = plan.sections.find((s) => s.specialWeek === 'uas')?.week;
  const taskCount = plan.assessmentComponents.filter((a) => a.kind === 'task').length;
  const compCount = plan.assessmentComponents.filter((a) => a.kind === 'component').length;

  const lines: string[] = [
    `Saya sudah membaca dan memetakan dokumen RPS **${payload.sourceFileName || 'PDF'}** menjadi draf mata kuliah baru beserta rencana pembelajarannya:`,
    '',
    `- **Mata Kuliah:** \`${payload.code}\` — **${payload.title}**${
      payload.credits ? ` (${payload.credits} SKS)` : ''
    }${payload.curriculumSemester ? ` · Semester ${payload.curriculumSemester}` : ''}`,
    `- **Capaian Pembelajaran:** ${plan.cplOutcomes.length} CPL · ${plan.cpmkOutcomes.length} CPMK · ${plan.subCpmkOutcomes.length} Sub-CPMK`,
    `- **Rencana Mingguan:** ${plan.sections.length} pertemuan${
      utsWeek || uasWeek
        ? ` (${[utsWeek ? `UTS Minggu ${utsWeek}` : null, uasWeek ? `UAS Minggu ${uasWeek}` : null]
            .filter(Boolean)
            .join(', ')})`
        : ''
    }`,
    `- **Penilaian & Tugas:** ${compCount} komponen penilaian${
      taskCount > 0 ? ` · ${taskCount} rancangan tugas kolaboratif/proyek` : ''
    }`,
  ];

  if (plan.courseDetails.workload?.total) {
    lines.push(
      `- **Beban Belajar (Workload):** ${plan.courseDetails.workload.total} jam${
        plan.courseDetails.workload.ideal
          ? ` (ideal ${plan.courseDetails.workload.ideal} jam)`
          : ''
      }`
    );
  }

  if (warnings.length > 0) {
    lines.push('', '**Catatan pemeriksaan:**');
    for (const w of warnings.slice(0, 4)) {
      lines.push(`- ${w}`);
    }
  }

  lines.push(
    '',
    'Silakan tinjau ringkasan pada kartu di bawah (Anda juga bisa mengubah kode, nama, SKS, atau semester lewat **Edit**), lalu klik **Confirm** untuk membuat mata kuliah dan menyimpan seluruh RPS-nya sekaligus.'
  );

  return lines.join('\n');
}

export async function extractCourseAndRpsFromPdf(params: {
  fileName: string;
  mimeType: string;
  contentBase64: string;
  lecturerPrompt?: string;
  lecturerId: string;
  signal?: AbortSignal;
}): Promise<RpsPdfExtractionResult> {
  const mime = params.mimeType.trim().toLowerCase();
  if (!ALLOWED_RPS_PDF_MIME_TYPES.has(mime)) {
    throw new Error(
      `Unsupported RPS file type (${mime}). Upload a PDF or image (PNG, JPEG, WebP).`
    );
  }

  const base64Clean = params.contentBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!base64Clean) {
    throw new Error('Attached RPS file is empty.');
  }
  const approxBytes = Math.floor((base64Clean.length * 3) / 4);
  if (approxBytes > MAX_RPS_PDF_BYTES) {
    throw new Error(
      `RPS file exceeds the ${Math.round(MAX_RPS_PDF_BYTES / (1024 * 1024))} MB limit.`
    );
  }

  const userExtra = params.lecturerPrompt?.trim()
    ? `\n\nAdditional instruction from the lecturer:\n${params.lecturerPrompt.trim().slice(0, 1000)}`
    : '';

  const aiResult = await generateTextWithAI(
    {
      feature: 'rpsAndActivity',
      lecturerId: params.lecturerId,
      signal: params.signal,
      maxOutputTokens: 16384,
      jsonSchema: RPS_PDF_EXTRACT_SCHEMA,
      systemInstruction: SYSTEM_INSTRUCTION,
      prompt: `Extract the full course identity and complete RPS plan from the attached document "${params.fileName}". Return strictly valid JSON matching the schema.${userExtra}`,
      inlineAudioOrImage: {
        mimeType: mime,
        data: base64Clean,
      },
    },
    { timeoutMs: 120_000 }
  );

  let parsed: unknown;
  try {
    const cleanedJson = aiResult.text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    parsed = JSON.parse(cleanedJson);
  } catch {
    throw new Error('AI returned unreadable JSON while parsing the RPS PDF. Please try again.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI returned an invalid RPS payload.');
  }

  const { payload, warnings } = sanitizeExtractedCourseRpsPayload(
    parsed as Record<string, unknown>,
    params.fileName
  );

  return {
    payload,
    modelUsed: aiResult.modelUsed,
    providerName: aiResult.providerName,
    warnings,
  };
}
