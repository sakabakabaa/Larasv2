import type { ApiErrorCode } from '../../data/api/types';

export type ErrorCopyKind =
  | 'offline'
  | 'expired'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'conflict'
  | 'validation'
  | 'server';

export interface ErrorCopyResult {
  kind: ErrorCopyKind;
  title: string;
  description: string;
  actionLabel: string;
  retryAfterMs?: number;
}

export type SaveStatusKind = 'saved' | 'saving' | 'unsaved' | 'offline' | 'error';

export interface SaveStatusCopy {
  label: string;
  ariaLabel: string;
  tone: 'success' | 'info' | 'warning' | 'danger';
  showRetry: boolean;
}

export interface ConflictField {
  id: string;
  label: string;
  yours: string;
  theirs: string;
  base?: string;
}

export type ConflictChoice = 'yours' | 'theirs';

interface ErrorLike {
  code?: ApiErrorCode | string;
  status?: number;
  message?: string;
  retryAfterMs?: number;
}

/**
 * Computes exponential backoff delay in ms, respecting an explicit server retryAfterMs.
 */
export function computeRetryDelayMs(
  attempt: number,
  retryAfterMs?: number,
  baseMs = 1000,
  maxMs = 30000
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const exp = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.max(Math.min(maxMs, Math.ceil(retryAfterMs)), exp);
  }
  return exp;
}

/**
 * Formats milliseconds into plain Indonesian duration text (no raw ms or error codes).
 */
export function formatRetryAfterIndonesian(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'beberapa saat';
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) {
    return `${seconds} detik`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} menit`;
}

function detectCodeFromError(error: unknown): { code: ApiErrorCode; retryAfterMs?: number } {
  if (!error || typeof error !== 'object') {
    return { code: 'UNKNOWN' };
  }
  const candidate = error as ErrorLike;
  const retryAfterMs =
    typeof candidate.retryAfterMs === 'number' && candidate.retryAfterMs > 0
      ? candidate.retryAfterMs
      : undefined;

  if (typeof candidate.code === 'string') {
    const upper = candidate.code.toUpperCase();
    if (
      upper === 'OFFLINE' ||
      upper === 'NETWORK_ERROR' ||
      upper === 'UNAUTHORIZED' ||
      upper === 'FORBIDDEN' ||
      upper === 'NOT_FOUND' ||
      upper === 'CONFLICT' ||
      upper === 'RATE_LIMITED' ||
      upper === 'VALIDATION_ERROR' ||
      upper === 'SERVER_ERROR'
    ) {
      return { code: upper as ApiErrorCode, retryAfterMs };
    }
  }

  if (typeof candidate.status === 'number') {
    if (candidate.status === 0) return { code: 'OFFLINE', retryAfterMs };
    if (candidate.status === 401) return { code: 'UNAUTHORIZED', retryAfterMs };
    if (candidate.status === 403) return { code: 'FORBIDDEN', retryAfterMs };
    if (candidate.status === 404) return { code: 'NOT_FOUND', retryAfterMs };
    if (candidate.status === 409) return { code: 'CONFLICT', retryAfterMs };
    if (candidate.status === 429) return { code: 'RATE_LIMITED', retryAfterMs };
    if (candidate.status === 400 || candidate.status === 422) {
      return { code: 'VALIDATION_ERROR', retryAfterMs };
    }
    if (candidate.status >= 500) return { code: 'SERVER_ERROR', retryAfterMs };
  }

  return { code: 'UNKNOWN', retryAfterMs };
}

/**
 * Maps an error into plain Indonesian copy with no raw error codes or HTTP numbers.
 */
export function getErrorCopy(error: unknown, contextLabel?: string): ErrorCopyResult {
  const { code, retryAfterMs } = detectCodeFromError(error);
  const subject = contextLabel?.trim();

  switch (code) {
    case 'OFFLINE':
    case 'NETWORK_ERROR':
      return {
        kind: 'offline',
        title: 'Koneksi internet terputus',
        description:
          'Periksa jaringan Wi-Fi atau seluler Anda, lalu coba lagi. Perubahan yang belum terkirim tetap aman.',
        actionLabel: 'Coba lagi',
        retryAfterMs,
      };
    case 'UNAUTHORIZED':
      return {
        kind: 'expired',
        title: 'Sesi Anda telah berakhir',
        description:
          'Silakan masuk kembali untuk melanjutkan. Pekerjaan yang sudah Anda ketik tetap tersimpan di perangkat.',
        actionLabel: 'Masuk kembali',
        retryAfterMs,
      };
    case 'FORBIDDEN':
      return {
        kind: 'forbidden',
        title: 'Anda tidak memiliki akses ke halaman ini',
        description:
          'Fitur atau data ini hanya dapat dibuka oleh akun dengan peran yang sesuai. Kembali ke beranda atau hubungi dosen pengampu.',
        actionLabel: 'Kembali ke Beranda',
      };
    case 'NOT_FOUND':
      return {
        kind: 'not_found',
        title: subject ? `${subject} tidak ditemukan` : 'Data tidak ditemukan',
        description:
          'Konten yang Anda cari mungkin telah dihapus, dipindahkan, atau tautannya sudah tidak berlaku.',
        actionLabel: 'Kembali ke Beranda',
      };
    case 'RATE_LIMITED': {
      const waitText = retryAfterMs ? formatRetryAfterIndonesian(retryAfterMs) : 'beberapa saat';
      return {
        kind: 'rate_limited',
        title: 'Terlalu banyak permintaan dalam waktu singkat',
        description: `Tunggu ${waitText} sebelum mencoba lagi agar layanan tetap responsif.`,
        actionLabel: 'Coba lagi',
        retryAfterMs,
      };
    }
    case 'CONFLICT':
      return {
        kind: 'conflict',
        title: 'Perubahan berkonflik dengan versi terbaru',
        description:
          'Data ini baru saja diperbarui dari perangkat atau tab lain. Bandingkan kedua versi sebelum menyimpan.',
        actionLabel: 'Tinjau perbedaan',
      };
    case 'VALIDATION_ERROR':
      return {
        kind: 'validation',
        title: 'Periksa kembali isian Anda',
        description:
          'Masih ada data yang belum sesuai atau melewati batas panjang yang diperbolehkan. Perbaiki isian yang ditandai lalu simpan ulang.',
        actionLabel: 'Perbaiki isian',
      };
    default:
      return {
        kind: 'server',
        title: subject ? `Gagal memuat ${subject}` : 'Terjadi kendala saat memuat data',
        description:
          'Layanan sedang mengalami gangguan sementara. Tunggu sejenak lalu tekan tombol di bawah untuk mencoba lagi.',
        actionLabel: 'Coba lagi',
        retryAfterMs,
      };
  }
}

export function getSaveStatusCopy(
  status: SaveStatusKind,
  pendingCount = 0
): SaveStatusCopy {
  switch (status) {
    case 'saving':
      return {
        label: 'Menyimpan...',
        ariaLabel: 'Sedang menyimpan perubahan',
        tone: 'info',
        showRetry: false,
      };
    case 'offline':
      return {
        label:
          pendingCount > 0
            ? `Menunggu koneksi (${pendingCount})`
            : 'Menunggu koneksi',
        ariaLabel:
          pendingCount > 0
            ? `Menunggu koneksi internet, ${pendingCount} perubahan dalam antrean`
            : 'Menunggu koneksi internet',
        tone: 'warning',
        showRetry: true,
      };
    case 'unsaved':
      return {
        label: 'Belum tersimpan',
        ariaLabel: 'Perubahan belum tersimpan',
        tone: 'warning',
        showRetry: true,
      };
    case 'error':
      return {
        label: 'Belum tersimpan',
        ariaLabel: 'Gagal menyimpan perubahan, coba lagi',
        tone: 'danger',
        showRetry: true,
      };
    case 'saved':
    default:
      return {
        label: 'Tersimpan',
        ariaLabel: 'Semua perubahan tersimpan',
        tone: 'success',
        showRetry: false,
      };
  }
}

/**
 * Classifies conflict fields into truly conflicting vs auto-mergeable entries.
 */
export function partitionConflictFields(fields: ConflictField[]): {
  conflicting: ConflictField[];
  autoMergeable: Array<{ id: string; resolvedValue: string; choice: ConflictChoice }>;
} {
  const conflicting: ConflictField[] = [];
  const autoMergeable: Array<{ id: string; resolvedValue: string; choice: ConflictChoice }> = [];

  for (const field of fields) {
    if (field.yours === field.theirs) {
      autoMergeable.push({ id: field.id, resolvedValue: field.yours, choice: 'yours' });
    } else if (field.base !== undefined && field.yours === field.base) {
      autoMergeable.push({ id: field.id, resolvedValue: field.theirs, choice: 'theirs' });
    } else if (field.base !== undefined && field.theirs === field.base) {
      autoMergeable.push({ id: field.id, resolvedValue: field.yours, choice: 'yours' });
    } else {
      conflicting.push(field);
    }
  }

  return { conflicting, autoMergeable };
}

export function resolveMergedConflictValues(
  fields: ConflictField[],
  choices: Record<string, ConflictChoice>
): Record<string, string> {
  const { autoMergeable } = partitionConflictFields(fields);
  const autoMap = new Map(autoMergeable.map((a) => [a.id, a.resolvedValue]));
  const result: Record<string, string> = {};

  for (const field of fields) {
    if (autoMap.has(field.id)) {
      result[field.id] = autoMap.get(field.id)!;
      continue;
    }
    const choice = choices[field.id] ?? 'yours';
    result[field.id] = choice === 'theirs' ? field.theirs : field.yours;
  }

  return result;
}
