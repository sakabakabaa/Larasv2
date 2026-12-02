/**
 * Shared pure utilities for safe in-app file previewing (PDF, images, audio, plain text).
 * Used on both the Express server (MIME & magic-byte enforcement) and the React client
 * (format routing, upload size checks, and internal URL detection).
 */

export const MAX_PREVIEW_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB

export type PreviewFileKind = 'pdf' | 'image' | 'audio' | 'text' | 'unsupported';

const BLOCKED_INLINE_MIMES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'application/x-javascript',
  'application/xml',
  'text/xml',
]);

const BLOCKED_INLINE_EXTENSIONS = new Set([
  'html',
  'htm',
  'xhtml',
  'svg',
  'svgz',
  'js',
  'mjs',
  'cjs',
  'xml',
  'xsl',
  'xslt',
  'swf',
]);

const PDF_MIMES = new Set(['application/pdf']);

const IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/flac',
]);

const TEXT_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'text/csv',
  'application/json',
]);

const EXTENSION_TO_SAFE_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  log: 'text/plain',
  srt: 'text/plain',
  vtt: 'text/plain',
};

export function normalizeMimeType(mimeType?: string | null): string {
  if (!mimeType || typeof mimeType !== 'string') return '';
  return mimeType.split(';')[0].trim().toLowerCase();
}

export function extractFileExtension(fileName?: string | null): string {
  if (!fileName || typeof fileName !== 'string') return '';
  const clean = fileName.split('?')[0].split('#')[0].trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot < 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).toLowerCase();
}

export function classifyPreviewFile(
  fileName?: string | null,
  mimeType?: string | null
): PreviewFileKind {
  const mime = normalizeMimeType(mimeType);
  const ext = extractFileExtension(fileName);

  if (BLOCKED_INLINE_MIMES.has(mime) || BLOCKED_INLINE_EXTENSIONS.has(ext)) {
    return 'unsupported';
  }

  if (PDF_MIMES.has(mime)) return 'pdf';
  if (IMAGE_MIMES.has(mime)) return 'image';
  if (AUDIO_MIMES.has(mime)) return 'audio';
  if (TEXT_MIMES.has(mime)) return 'text';

  if (ext) {
    const extMime = EXTENSION_TO_SAFE_MIME[ext];
    if (extMime) {
      if (PDF_MIMES.has(extMime)) return 'pdf';
      if (IMAGE_MIMES.has(extMime)) return 'image';
      if (AUDIO_MIMES.has(extMime)) return 'audio';
      if (TEXT_MIMES.has(extMime)) return 'text';
    }
  }

  return 'unsupported';
}

function startsWithActiveMarkup(headerBytes: Uint8Array): boolean {
  let text = '';
  const len = Math.min(headerBytes.length, 256);
  for (let i = 0; i < len; i++) {
    const b = headerBytes[i];
    if (b === 0) return false;
    text += String.fromCharCode(b);
  }
  const trimmed = text.replace(/^\uFEFF/, '').trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<svg') ||
    trimmed.startsWith('<script') ||
    trimmed.startsWith('<?xml')
  );
}

/**
 * Inspects file magic bytes (when available), declared MIME, and file extension
 * to return a strictly allowlisted inline Content-Type, or null if the file must
 * NOT be served inline (e.g., HTML, SVG, scripts, Office archives, ZIP).
 */
export function resolveSafeInlineMimeType(params: {
  fileName?: string | null;
  declaredMimeType?: string | null;
  headerBytes?: Uint8Array | null;
}): string | null {
  const mime = normalizeMimeType(params.declaredMimeType);
  const ext = extractFileExtension(params.fileName);

  if (BLOCKED_INLINE_MIMES.has(mime) || BLOCKED_INLINE_EXTENSIONS.has(ext)) {
    return null;
  }

  const bytes = params.headerBytes;
  if (bytes && bytes.length >= 4) {
    // Active HTML / SVG / XML / Script payloads are never served inline
    if (startsWithActiveMarkup(bytes)) {
      return null;
    }

    // PDF: %PDF-
    if (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    ) {
      return 'application/pdf';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'image/png';
    }

    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }

    // GIF: GIF87a / GIF89a
    if (
      bytes.length >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    ) {
      return 'image/gif';
    }

    // WebP: RIFF....WEBP
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }

    // ZIP / DOCX / PPTX / XLSX magic bytes: PK\x03\x04
    if (
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04
    ) {
      return null;
    }

    // WAV: RIFF....WAVE
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x41 &&
      bytes[10] === 0x56 &&
      bytes[11] === 0x45
    ) {
      return 'audio/wav';
    }

    // OGG: OggS
    if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
      return 'audio/ogg';
    }

    // FLAC: fLaC
    if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) {
      return 'audio/flac';
    }

    // MP3: ID3 or frame sync FF FB / FF F3 / FF F2
    if (
      (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
      (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
    ) {
      if (ext === 'mp3' || AUDIO_MIMES.has(mime)) {
        return 'audio/mpeg';
      }
    }
  }

  if (mime === 'image/jpg') return 'image/jpeg';
  if (mime === 'audio/mp3') return 'audio/mpeg';
  if (mime === 'audio/x-wav' || mime === 'audio/wave') return 'audio/wav';
  if (mime === 'audio/x-m4a' || mime === 'audio/m4a') return 'audio/mp4';
  if (mime === 'text/x-markdown') return 'text/markdown';

  if (
    PDF_MIMES.has(mime) ||
    IMAGE_MIMES.has(mime) ||
    AUDIO_MIMES.has(mime) ||
    TEXT_MIMES.has(mime)
  ) {
    return mime;
  }

  if (ext && EXTENSION_TO_SAFE_MIME[ext]) {
    return EXTENSION_TO_SAFE_MIME[ext];
  }

  return null;
}

export function validateUploadFileSize(
  sizeBytes: number,
  maxBytes: number = MAX_PREVIEW_UPLOAD_BYTES
): { ok: true } | { ok: false; error: string } {
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return { ok: false, error: 'Invalid file size.' };
  }
  if (sizeBytes > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return { ok: false, error: `File exceeds the ${maxMb} MB maximum size limit.` };
  }
  return { ok: true };
}

export function formatFileSizeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function buildSubmissionAttachmentContentUrl(
  submissionId: string,
  version?: number
): string {
  const base = `/api/submissions/${encodeURIComponent(submissionId)}/attachment-content`;
  if (typeof version === 'number' && Number.isInteger(version) && version > 0) {
    return `${base}?version=${version}`;
  }
  return base;
}

export function buildCourseFileContentUrl(fileId: string): string {
  return `/api/files/${encodeURIComponent(fileId)}/content`;
}

/**
 * Extracts a course file ID when a builder link points to an internal course file endpoint
 * such as `/api/files/<id>/download` or `/api/files/<id>/content`.
 * Returns null for external URLs or non-file paths.
 */
export function parseInternalFileIdFromUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('/api/files/')) return null;
  const match = trimmed.match(/^\/api\/files\/([^/?#]+)\/(?:download|download-url|content)(?:[?#].*)?$/);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function isInternalPreviewableMediaUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/media/lessons/')) return true;
  if (parseInternalFileIdFromUrl(trimmed)) return true;
  return false;
}

function escapePdfString(raw: string): string {
  const ascii = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7e]/g, '?');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Generates a compact, standards-compliant single-page PDF 1.4 document in pure JS.
 * Used only in mock/demo mode for seeded PDFs that lack stored binary bytes.
 */
export function buildMinimalPdfBytes(title: string, bodyLines: string[]): Uint8Array {
  const wrappedLines: string[] = [];
  for (const rawLine of bodyLines) {
    const clean = rawLine.trim();
    if (!clean) {
      wrappedLines.push('');
      continue;
    }
    let remaining = clean;
    while (remaining.length > 78 && wrappedLines.length < 38) {
      const splitAt = remaining.lastIndexOf(' ', 78);
      const idx = splitAt > 20 ? splitAt : 78;
      wrappedLines.push(remaining.slice(0, idx).trim());
      remaining = remaining.slice(idx).trim();
    }
    if (wrappedLines.length < 38) {
      wrappedLines.push(remaining);
    }
  }

  const streamOps: string[] = [
    'BT',
    '/F1 15 Tf',
    '54 756 Td',
    `(${escapePdfString(title.slice(0, 76))}) Tj`,
    '/F1 10.5 Tf',
    '0 -26 Td',
    '15 TL',
  ];

  const linesToDraw = wrappedLines.length > 0 ? wrappedLines : ['(Document preview)'];
  for (const line of linesToDraw.slice(0, 38)) {
    streamOps.push(`(${escapePdfString(line)}) Tj`);
    streamOps.push('T*');
  }
  streamOps.push('ET');
  const streamContent = streamOps.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const out = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    out[i] = pdf.charCodeAt(i) & 0xff;
  }
  return out;
}
