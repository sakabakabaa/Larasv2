import { MAX_PREVIEW_UPLOAD_BYTES } from './filePreview.ts';

export const MAX_AUDIO_RECORDING_BYTES = MAX_PREVIEW_UPLOAD_BYTES; // 10 MiB

export const AUDIO_RECORDING_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

export const ALLOWED_AUDIO_UPLOAD_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/aac',
  'audio/flac',
]);

export function normalizeAudioMimeType(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const base = raw.split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  return base;
}

export function isAllowedAudioMimeType(raw?: string | null): boolean {
  const normalized = normalizeAudioMimeType(raw);
  return ALLOWED_AUDIO_UPLOAD_MIMES.has(normalized);
}

export function audioExtensionForMimeType(raw?: string | null): string {
  const normalized = normalizeAudioMimeType(raw);
  if (normalized === 'audio/ogg') return 'ogg';
  if (normalized === 'audio/mp4') return 'm4a';
  if (normalized === 'audio/mpeg') return 'mp3';
  if (normalized === 'audio/wav') return 'wav';
  if (normalized === 'audio/aac') return 'aac';
  if (normalized === 'audio/flac') return 'flac';
  return 'webm';
}

export function pickSupportedAudioMimeType(
  isTypeSupported?: (mime: string) => boolean
): string {
  if (typeof isTypeSupported !== 'function') return '';
  for (const candidate of AUDIO_RECORDING_MIME_CANDIDATES) {
    try {
      if (isTypeSupported(candidate)) return candidate;
    } catch {
      // Ignore browsers that throw on unknown MIME strings.
    }
  }
  return '';
}

export function buildAudioRecordingFileName(
  prefix: string,
  mimeType: string,
  stamp: number = Date.now()
): string {
  const ext = audioExtensionForMimeType(mimeType);
  const sep = prefix.includes('_') ? '_' : '-';
  return `${prefix}${sep}${stamp}.${ext}`;
}

export type AudioSubmitValidationResult =
  | { ok: true }
  | { ok: false; reason: 'recording' | 'empty' | 'tooLarge' };

export function validateAudioRecordingSubmit(params: {
  recording: boolean;
  byteLength: number;
  maxBytes?: number;
}): AudioSubmitValidationResult {
  if (params.recording) {
    return { ok: false, reason: 'recording' };
  }
  if (!Number.isFinite(params.byteLength) || params.byteLength <= 0) {
    return { ok: false, reason: 'empty' };
  }
  const limit = params.maxBytes ?? MAX_AUDIO_RECORDING_BYTES;
  if (params.byteLength > limit) {
    return { ok: false, reason: 'tooLarge' };
  }
  return { ok: true };
}
