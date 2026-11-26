export type SaveErrorKind = 'offline' | 'expired' | 'conflict' | 'closed' | 'final' | 'server';
export interface ClassifiedSaveError { kind: SaveErrorKind; message: string; }

export function classifySaveError(error: unknown): ClassifiedSaveError {
  const value = error as { status?: number; code?: string; name?: string; message?: string };
  const message = value?.message || 'Jawaban belum tersimpan. Coba lagi.';
  if (value?.status === 401 || value?.code === 'expired') return { kind: 'expired', message: 'Sesi berakhir. Draf tetap tersimpan. Masuk lagi untuk melanjutkan.' };
  if (value?.code === 'final') return { kind: 'final', message: 'Jawaban sudah dikumpulkan.' };
  if (value?.status === 409 || value?.code === 'conflict') return { kind: 'conflict', message: 'Jawaban berubah di tempat lain. Periksa kedua versi sebelum melanjutkan.' };
  if (value?.code === 'closed') return { kind: 'closed', message };
  if (value?.status === undefined || value.status === 0 || ['TypeError', 'AbortError', 'TimeoutError'].includes(value?.name || '')) return { kind: 'offline', message: 'Koneksi terputus. Jawaban disimpan di perangkat.' };
  return { kind: 'server', message: 'Kelas belum dapat dihubungi. Coba lagi.' };
}
