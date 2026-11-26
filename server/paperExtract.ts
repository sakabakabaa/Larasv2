import { generateTextWithAI } from './aiService.ts';

export interface EnrolledStudentCandidate {
  id: string;
  name: string;
  nim: string;
}

export interface PaperStudentMatchResult {
  matchStatus: 'matched' | 'ambiguous' | 'unmatched';
  matchedStudent: EnrolledStudentCandidate | null;
  candidates: EnrolledStudentCandidate[];
  skippedReason?: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches extracted paper text strictly against students actively enrolled in the course.
 * - Matches exact NIM tokens first (delimited so substrings of longer numbers don't false-match).
 * - Falls back to case-insensitive full-name matches.
 * - Skips ambiguous matches (2+ enrolled students) rather than guessing.
 */
export function matchExtractedTextToEnrolledStudents(
  extractedText: string,
  enrolledStudents: EnrolledStudentCandidate[]
): PaperStudentMatchResult {
  const cleanText = (extractedText ?? '').trim();
  if (!cleanText || enrolledStudents.length === 0) {
    return {
      matchStatus: 'unmatched',
      matchedStudent: null,
      candidates: [],
      skippedReason: 'No enrolled student identifier found in extracted text.',
    };
  }

  const nimMatches: EnrolledStudentCandidate[] = [];
  for (const stu of enrolledStudents) {
    const nim = (stu.nim ?? '').trim();
    if (!nim) continue;
    const pattern = new RegExp(`(^|[^a-zA-Z0-9])${escapeRegExp(nim)}([^a-zA-Z0-9]|$)`, 'i');
    if (pattern.test(cleanText)) {
      nimMatches.push(stu);
    }
  }

  if (nimMatches.length === 1) {
    return {
      matchStatus: 'matched',
      matchedStudent: nimMatches[0],
      candidates: nimMatches,
    };
  }
  if (nimMatches.length > 1) {
    return {
      matchStatus: 'ambiguous',
      matchedStudent: null,
      candidates: nimMatches,
      skippedReason: `Ambiguous NIM match (${nimMatches.length} enrolled students found). Please select the student manually.`,
    };
  }

  const lowerText = cleanText.toLowerCase();
  const nameMatches: EnrolledStudentCandidate[] = [];
  for (const stu of enrolledStudents) {
    const fullName = (stu.name ?? '').trim().toLowerCase();
    if (fullName.length < 3) continue;
    const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(fullName)}([^a-z0-9]|$)`, 'i');
    if (pattern.test(lowerText)) {
      nameMatches.push(stu);
    }
  }

  if (nameMatches.length === 1) {
    return {
      matchStatus: 'matched',
      matchedStudent: nameMatches[0],
      candidates: nameMatches,
    };
  }
  if (nameMatches.length > 1) {
    return {
      matchStatus: 'ambiguous',
      matchedStudent: null,
      candidates: nameMatches,
      skippedReason: `Ambiguous student name match (${nameMatches.length} enrolled students found). Please select the student manually.`,
    };
  }

  return {
    matchStatus: 'unmatched',
    matchedStudent: null,
    candidates: [],
    skippedReason: 'No enrolled student NIM or name matched the extracted text.',
  };
}

export const MAX_PAPER_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_PAPER_BASE64_CHARS = Math.ceil((MAX_PAPER_BYTES * 4) / 3) + 1024;

export async function extractPaperSubmissionText(params: {
  lecturerId: string;
  fileName: string;
  mimeType?: string;
  contentBase64?: string;
  rawText?: string;
  signal?: AbortSignal;
}): Promise<{ extractedText: string; method: 'text' | 'ai_ocr' }> {
  if (typeof params.rawText === 'string' && params.rawText.trim()) {
    return {
      extractedText: params.rawText.trim().slice(0, 20_000),
      method: 'text',
    };
  }

  const base64Clean = (params.contentBase64 ?? '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!base64Clean) {
    throw Object.assign(new Error('Provide rawText or contentBase64 for paper extraction.'), {
      status: 400,
    });
  }

  const buf = Buffer.from(base64Clean, 'base64');
  if (buf.byteLength === 0 || buf.byteLength > MAX_PAPER_BYTES) {
    throw Object.assign(new Error('Uploaded paper file is empty or exceeds 10 MiB limit.'), {
      status: 400,
    });
  }

  const mime = (params.mimeType ?? '').toLowerCase();
  const isPlainText =
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    /\.(txt|md|csv)$/i.test(params.fileName);

  if (isPlainText) {
    const decoded = buf.toString('utf8').trim();
    if (!decoded) {
      throw Object.assign(new Error('Uploaded text file contains no readable text.'), {
        status: 400,
      });
    }
    return { extractedText: decoded.slice(0, 20_000), method: 'text' };
  }

  const isSupportedBinary =
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/webp' ||
    mime === 'application/pdf';

  if (!isSupportedBinary) {
    throw Object.assign(
      new Error('Unsupported file type for paper extraction. Upload PNG, JPEG, WebP, PDF, or TXT.'),
      { status: 400 }
    );
  }

  const result = await generateTextWithAI({
    lecturerId: params.lecturerId,
    signal: params.signal,
    feature: 'gradingDraft',
    systemInstruction:
      'Transcribe all visible text, student name, NIM/student ID, and written answers from this scanned student paper verbatim. Do not invent or guess missing text; if a word is illegible, write [illegible]. Output plain text only.',
    prompt: `Transcribe scanned paper submission "${params.fileName}".`,
    inlineAudioOrImage: {
      mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
      data: base64Clean,
    },
  });

  const extractedText = result.text.trim().slice(0, 20_000);
  if (!extractedText) {
    throw Object.assign(new Error('Could not extract readable text from the scanned paper.'), {
      status: 422,
    });
  }
  return { extractedText, method: 'ai_ocr' };
}
