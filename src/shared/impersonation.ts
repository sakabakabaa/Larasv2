export type ImpersonationMode = 'view' | 'full';

export type CredentialChangeKind =
  | 'email'
  | 'password'
  | 'deactivate'
  | 'recovery_reset'
  | 'recovery_email';

export interface CountdownState {
  text: string;
  minutes: number;
  seconds: number;
  remainingSec: number;
  expired: boolean;
  milestone: '60s' | '10s' | null;
}

export function formatImpersonationCountdown(
  expiresAtIso: string | null | undefined,
  nowMs: number = Date.now()
): CountdownState {
  if (!expiresAtIso) {
    return {
      text: 'Sisa 00:00',
      minutes: 0,
      seconds: 0,
      remainingSec: 0,
      expired: true,
      milestone: null,
    };
  }
  const expiresMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresMs)) {
    return {
      text: 'Sisa 00:00',
      minutes: 0,
      seconds: 0,
      remainingSec: 0,
      expired: true,
      milestone: null,
    };
  }
  const diffMs = Math.max(0, expiresMs - nowMs);
  const remainingSec = Math.ceil(diffMs / 1000);
  const expired = diffMs <= 0;
  const minutes = Math.floor(remainingSec / 60);
  const seconds = remainingSec % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const milestone: '60s' | '10s' | null =
    remainingSec === 60 ? '60s' : remainingSec === 10 ? '10s' : null;
  return {
    text: `Sisa ${mm}:${ss}`,
    minutes,
    seconds,
    remainingSec,
    expired,
    milestone,
  };
}

export function getImpersonationBarHeightPx(
  active: boolean,
  viewportWidth: number = 1280
): number {
  if (!active) return 0;
  return viewportWidth < 640 ? 56 : 44;
}

export function isStepUpValid(
  stepUpActiveUntil: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!stepUpActiveUntil) return false;
  const untilMs = Date.parse(stepUpActiveUntil);
  return Number.isFinite(untilMs) && untilMs > nowMs;
}

export function extractRevertTokenFromSearch(search: string): string | null {
  if (!search) return null;
  const normalized = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(normalized);
  const token = params.get('revertCredential');
  if (!token || !token.trim()) return null;
  return token.trim();
}

export function stripQueryParamFromUrl(
  urlParts: { pathname: string; search: string; hash: string },
  key: string
): string {
  const normalized = urlParts.search.startsWith('?')
    ? urlParts.search.slice(1)
    : urlParts.search;
  const params = new URLSearchParams(normalized);
  params.delete(key);
  const nextSearch = params.toString();
  return `${urlParts.pathname}${nextSearch ? `?${nextSearch}` : ''}${urlParts.hash}`;
}

export function validateRevertTokenFormatClient(token: string): boolean {
  return /^[A-Za-z0-9_-]{32,256}$/.test(token.trim());
}

export function mapImpersonationErrorMessage(
  errorOrCode: unknown,
  fallback = 'Permintaan tidak dapat diproses.'
): string {
  const code =
    typeof errorOrCode === 'string'
      ? errorOrCode
      : errorOrCode && typeof errorOrCode === 'object' && 'code' in errorOrCode
      ? String((errorOrCode as { code?: unknown }).code ?? '')
      : '';
  const rawMessage =
    errorOrCode && typeof errorOrCode === 'object' && 'message' in errorOrCode
      ? String((errorOrCode as { message?: unknown }).message ?? '')
      : '';

  switch (code) {
    case 'PASSWORD_REQUIRED':
      return 'Kata sandi administrator wajib diisi.';
    case 'INVALID_PASSWORD':
      return 'Kata sandi administrator tidak sesuai.';
    case 'STEP_UP_RATE_LIMITED':
      return rawMessage || 'Terlalu banyak percobaan verifikasi kata sandi. Coba lagi nanti.';
    case 'STEP_UP_REQUIRED':
      return 'Verifikasi ulang kata sandi administrator diperlukan untuk aksi ini.';
    case 'CANNOT_IMPERSONATE_SELF':
      return 'Anda tidak dapat menyamar sebagai akun Anda sendiri.';
    case 'CANNOT_IMPERSONATE_ADMIN':
      return 'Akun administrator lain tidak dapat disamar.';
    case 'TARGET_DEACTIVATED':
      return 'Akun target sedang dinonaktifkan. Konfirmasi terlebih dahulu untuk melanjutkan.';
    case 'IMPERSONATION_ALREADY_ACTIVE':
      return 'Sesi penyamaran sudah aktif. Keluar terlebih dahulu sebelum berganti target.';
    case 'IMPERSONATION_RATE_LIMITED':
      return rawMessage || 'Terlalu banyak permintaan penyamaran. Coba beberapa saat lagi.';
    case 'IMPERSONATION_DISABLED':
      return 'Fitur penyamaran sedang dinonaktifkan oleh konfigurasi server.';
    case 'IMPERSONATION_EXPIRED':
    case 'IMPERSONATION_ENDED':
      return 'Sesi penyamaran berakhir.';
    case 'IMPERSONATION_READ_ONLY':
      return 'Mode Lihat: perubahan tidak diizinkan.';
    case 'IMPERSONATION_NOT_ACTIVE':
      return 'Tidak ada sesi penyamaran yang aktif.';
    case 'INVALID_REASON':
      return 'Alasan wajib diisi minimal 5 karakter (maksimal 500 karakter).';
    case 'TARGET_NOT_FOUND':
      return 'Akun pengguna target tidak ditemukan.';
    case 'EMAIL_TAKEN':
      return 'Alamat email tersebut sudah digunakan oleh akun lain.';
    case 'EMAIL_UNCHANGED':
      return 'Email baru sama dengan email saat ini.';
    case 'INVALID_EMAIL':
      return 'Format alamat email tidak valid.';
    case 'INVALID_REVERT_TOKEN':
      return 'Format tautan pemulihan tidak valid atau terpotong.';
    case 'REVERT_TOKEN_INVALID':
      return 'Tautan pemulihan tidak dikenali.';
    case 'REVERT_TOKEN_USED':
      return 'Tautan pemulihan sudah pernah digunakan sebelumnya.';
    case 'REVERT_TOKEN_EXPIRED':
      return 'Tautan pemulihan sudah kedaluwarsa (berlaku 24 jam).';
    case 'REVERT_EMAIL_CONFLICT':
      return 'Email sebelumnya kini digunakan oleh akun lain sehingga tidak dapat dipulihkan otomatis. Hubungi administrator.';
    case 'REVERT_RATE_LIMITED':
    case 'REVERT_TOKEN_RATE_LIMITED':
      return rawMessage || 'Terlalu banyak percobaan pemulihan. Tunggu beberapa saat.';
    case 'ADMIN_RATE_LIMITED':
      return rawMessage || 'Terlalu banyak perubahan akun dalam waktu singkat. Coba lagi nanti.';
    default:
      return rawMessage || fallback;
  }
}

export function formatRoleLabelIndonesian(role: 'admin' | 'dosen' | 'mahasiswa' | string): string {
  if (role === 'admin') return 'Administrator';
  if (role === 'dosen') return 'Dosen';
  if (role === 'mahasiswa') return 'Mahasiswa';
  return role;
}

export function formatRevertChangeKindLabel(changeKind: CredentialChangeKind | string): string {
  switch (changeKind) {
    case 'email':
      return 'Perubahan email login';
    case 'password':
      return 'Pengaturan ulang kata sandi';
    case 'deactivate':
      return 'Penonaktifan akun';
    case 'recovery_reset':
      return 'Reset email pemulihan';
    case 'recovery_email':
      return 'Perubahan email pemulihan';
    default:
      return 'Perubahan kredensial akun';
  }
}

export function formatAdminAccessEntryTitle(entry: {
  kind: 'impersonation' | 'credential_change' | string;
  action: string;
  mode?: 'view' | 'full' | null;
}): string {
  if (entry.kind === 'impersonation') {
    if (entry.action === 'Started Full Impersonation') return 'Menyamar dalam mode Kendali penuh';
    if (entry.action === 'Upgraded Impersonation to Full') return 'Meningkatkan penyamaran ke Kendali penuh';
    if (entry.action === 'Started View Impersonation') return 'Menyamar dalam Mode Lihat';
    if (entry.action === 'Stopped Impersonation') return 'Mengakhiri sesi penyamaran';
    return entry.mode === 'full'
      ? 'Menyamar dalam mode Kendali penuh'
      : entry.mode === 'view'
      ? 'Menyamar dalam Mode Lihat'
      : 'Akses penyamaran akun';
  }
  if (entry.action === 'reactivate') return 'Pengaktifan kembali akun';
  return formatRevertChangeKindLabel(entry.action);
}

export function shouldShowRecoveryEmailPrompt(params: {
  user: { id: string; role: string; recoveryEmail?: string | null } | null | undefined;
  impersonation: { active: boolean } | null | undefined;
  isSnoozed: boolean;
}): boolean {
  if (!params.user) return false;
  if (params.impersonation?.active) return false;
  if (params.user.role !== 'mahasiswa') return false;
  if (params.user.recoveryEmail) return false;
  if (params.isSnoozed) return false;
  return true;
}

export function shouldAutoOpenWelcomeTour(params: {
  user: { role: string; welcomeTourSeen?: boolean } | null | undefined;
  impersonation: { active: boolean } | null | undefined;
}): boolean {
  if (!params.user) return false;
  if (params.impersonation?.active) return false;
  if (params.user.role === 'admin') return false;
  if (params.user.welcomeTourSeen) return false;
  return true;
}
