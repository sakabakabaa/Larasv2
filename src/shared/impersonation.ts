import { t } from '../i18n/store';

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
      text: t('impersonation.countdown', { time: '00:00' }),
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
      text: t('impersonation.countdown', { time: '00:00' }),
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
    text: t('impersonation.countdown', { time: `${mm}:${ss}` }),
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
  fallback = t('impersonation.error.fallback')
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
      return t('impersonation.error.passwordRequired');
    case 'INVALID_PASSWORD':
      return t('impersonation.error.invalidPassword');
    case 'STEP_UP_RATE_LIMITED':
      return rawMessage || t('impersonation.error.stepUpRateLimited');
    case 'STEP_UP_REQUIRED':
      return t('impersonation.error.stepUpRequired');
    case 'CANNOT_IMPERSONATE_SELF':
      return t('impersonation.error.cannotImpersonateSelf');
    case 'CANNOT_IMPERSONATE_ADMIN':
      return t('impersonation.error.cannotImpersonateAdmin');
    case 'TARGET_DEACTIVATED':
      return t('impersonation.error.targetDeactivated');
    case 'IMPERSONATION_ALREADY_ACTIVE':
      return t('impersonation.error.alreadyActive');
    case 'IMPERSONATION_RATE_LIMITED':
      return rawMessage || t('impersonation.error.rateLimited');
    case 'IMPERSONATION_DISABLED':
      return t('impersonation.error.disabled');
    case 'IMPERSONATION_EXPIRED':
    case 'IMPERSONATION_ENDED':
      return t('impersonation.error.ended');
    case 'IMPERSONATION_READ_ONLY':
      return t('impersonation.error.readOnly');
    case 'IMPERSONATION_NOT_ACTIVE':
      return t('impersonation.error.notActive');
    case 'INVALID_REASON':
      return t('impersonation.error.invalidReason');
    case 'TARGET_NOT_FOUND':
      return t('impersonation.error.targetNotFound');
    case 'EMAIL_TAKEN':
      return t('impersonation.error.emailTaken');
    case 'EMAIL_UNCHANGED':
      return t('impersonation.error.emailUnchanged');
    case 'INVALID_EMAIL':
      return t('impersonation.error.invalidEmail');
    case 'INVALID_REVERT_TOKEN':
      return t('impersonation.error.invalidRevertToken');
    case 'REVERT_TOKEN_INVALID':
      return t('impersonation.error.revertTokenInvalid');
    case 'REVERT_TOKEN_USED':
      return t('impersonation.error.revertTokenUsed');
    case 'REVERT_TOKEN_EXPIRED':
      return t('impersonation.error.revertTokenExpired');
    case 'REVERT_EMAIL_CONFLICT':
      return t('impersonation.error.revertEmailConflict');
    case 'REVERT_RATE_LIMITED':
    case 'REVERT_TOKEN_RATE_LIMITED':
      return rawMessage || t('impersonation.error.revertRateLimited');
    case 'ADMIN_RATE_LIMITED':
      return rawMessage || t('impersonation.error.adminRateLimited');
    default:
      return rawMessage || fallback;
  }
}

export function formatRoleLabelIndonesian(role: 'admin' | 'dosen' | 'mahasiswa' | string): string {
  if (role === 'admin') return t('auth.role.admin');
  if (role === 'dosen') return t('auth.role.lecturer');
  if (role === 'mahasiswa') return t('auth.role.student');
  return role;
}

export function formatRevertChangeKindLabel(changeKind: CredentialChangeKind | string): string {
  switch (changeKind) {
    case 'email':
      return t('impersonation.change.email');
    case 'password':
      return t('impersonation.change.password');
    case 'deactivate':
      return t('impersonation.change.deactivate');
    case 'recovery_reset':
      return t('impersonation.change.recoveryReset');
    case 'recovery_email':
      return t('impersonation.change.recoveryEmail');
    default:
      return t('impersonation.change.default');
  }
}

export function formatAdminAccessEntryTitle(entry: {
  kind: 'impersonation' | 'credential_change' | string;
  action: string;
  mode?: 'view' | 'full' | null;
}): string {
  if (entry.kind === 'impersonation') {
    if (entry.action === 'Started Full Impersonation') return t('impersonation.access.fullStarted');
    if (entry.action === 'Upgraded Impersonation to Full') return t('impersonation.access.upgraded');
    if (entry.action === 'Started View Impersonation') return t('impersonation.access.viewStarted');
    if (entry.action === 'Stopped Impersonation') return t('impersonation.access.stopped');
    return entry.mode === 'full'
      ? t('impersonation.access.fullStarted')
      : entry.mode === 'view'
      ? t('impersonation.access.viewStarted')
      : t('impersonation.access.generic');
  }
  if (entry.action === 'reactivate') return t('impersonation.access.reactivated');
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
