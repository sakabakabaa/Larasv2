// File metadata rules for stage 4 (library files and submission attachments). Pure functions, no I/O.
import type { CourseFileKind } from '../../src/types/lms.ts';

/** Largest file v2 accepts: POST /api/courses/:id/files (10 MB) and submission attachments (MAX_PAPER_BYTES, 10 MiB). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** A path segment from v1 data (record id, collection id, file name) that may be joined onto the storage root. */
export function isSafeSegment(s: string): boolean {
  if (!s || s.length > 255) return false;
  if (s === '.' || s.includes('..')) return false;
  return !/[\/\\\0]/.test(s);
}

export function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(name);
  return m ? m[1].toLowerCase() : '';
}

/** Same rules as detectFileKind in src/components/CourseFilesView.tsx (the v2 upload dialog). */
export function detectFileKind(fileName: string): CourseFileKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.ppt') || lower.endsWith('.pptx') || lower.endsWith('.key')) return 'slides';
  if (lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.json')) return 'dataset';
  if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp')) return 'image';
  if (lower.endsWith('.mp3') || lower.endsWith('.wav') || lower.endsWith('.m4a')) return 'audio';
  return 'doc';
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  zip: 'application/zip',
};

/** The type a browser would declare for the file name; unknown extensions are application/octet-stream. */
export const mimeFor = (name: string): string => MIME[extOf(name)] ?? 'application/octet-stream';

/**
 * Extensions the importer will not copy into the private bucket: scripts, executables and active web content. v2 never
 * serves these as safe files (its image check already refuses SVG/HTML), and a v1 import has no reason to carry them.
 */
const UNSUPPORTED_EXT = new Set([
  'exe', 'dll', 'bat', 'cmd', 'com', 'scr', 'msi', 'sh', 'ps1', 'vbs', 'jar', 'apk', 'php', 'js', 'mjs', 'html', 'htm', 'svg',
]);
export const isUnsupportedType = (name: string): boolean => UNSUPPORTED_EXT.has(extOf(name));

/** Text files whose content v2 copies into `attachment_text` (same rule as the v2 submission route). */
export const isTextLike = (name: string, mime: string): boolean => mime.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(name);

/** The size label v2 writes when the client sends none (server.ts, POST /api/courses/:id/files). */
export function sizeLabel(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** PocketBase stores `name.ext` as `name_<10 random chars>.ext`; this gives the readable name back. */
export function stripPocketBaseSuffix(stored: string): string {
  return stored.replace(/_[a-z0-9]{10}(?=\.[A-Za-z0-9]{1,10}$|$)/, '');
}

/** `Nov 22, 2026` (Asia/Jakarta), the style of the seeded `uploadedAt` labels. */
export function uploadedLabel(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(d);
}
