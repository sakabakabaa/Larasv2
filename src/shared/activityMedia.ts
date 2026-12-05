import { getMockBinary } from '../data/api/mock/binaryStore';
import type { StudentElementMediaRef } from '../types/lms';

const mockBlobUrlCache = new Map<string, string>();

/**
 * Resolves a browser-loadable URL for a student-uploaded activity media object.
 * - In mock mode, returns a cached `blob:` URL backed by `mockBinaryMap`.
 * - In real API mode, returns the authenticated same-origin content endpoint.
 */
export function resolveActivityMediaUrl(
  media: Pick<StudentElementMediaRef, 'mediaId' | 'courseId'>,
  fallbackCourseId?: string,
  options?: { download?: boolean }
): string | null {
  const mediaId = media.mediaId?.trim();
  if (!mediaId) return null;

  const mockEntry = getMockBinary(`activity-media:${mediaId}`);
  if (mockEntry) {
    const existing = mockBlobUrlCache.get(mediaId);
    if (existing) return existing;
    const blob = new Blob([new Uint8Array(mockEntry.bytes)], {
      type: mockEntry.mimeType || 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    mockBlobUrlCache.set(mediaId, url);
    return url;
  }

  const courseId = (media.courseId || fallbackCourseId || '').trim();
  if (!courseId) return null;
  const base = `/api/courses/${encodeURIComponent(courseId)}/activity-media/${encodeURIComponent(mediaId)}/content`;
  return options?.download ? `${base}?download=1` : base;
}

export function formatMediaBytes(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '0 KB';
  if (sizeBytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  }
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatAudioDuration(sec?: number): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
