import { t } from '../i18n/store';

export type SaveErrorKind = 'offline' | 'expired' | 'conflict' | 'closed' | 'final' | 'server';
export interface ClassifiedSaveError { kind: SaveErrorKind; message: string; }

export function classifySaveError(error: unknown): ClassifiedSaveError {
  const value = error as { status?: number; code?: string; name?: string; message?: string };
  const message = value?.message || t('saveError.defaultMessage');
  if (value?.status === 401 || value?.code === 'expired') return { kind: 'expired', message: t('saveError.expired') };
  if (value?.code === 'final') return { kind: 'final', message: t('saveError.final') };
  if (value?.status === 409 || value?.code === 'conflict') return { kind: 'conflict', message: t('saveError.conflict') };
  if (value?.code === 'closed') return { kind: 'closed', message };
  if (value?.status === undefined || value.status === 0 || ['TypeError', 'AbortError', 'TimeoutError'].includes(value?.name || '')) return { kind: 'offline', message: t('saveError.offline') };
  return { kind: 'server', message: t('saveError.server') };
}
