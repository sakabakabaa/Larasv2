import type { TranslationVars } from '../i18n/core';
import type { TKey, TranslationKey } from '../i18n/locales/en';
import { t as defaultT } from '../i18n/store';

type TranslateLike = (key: TKey, vars?: TranslationVars) => string;

export type PipelineStatus = 'baru' | 'ditangani' | 'menunggu_pengguna' | 'selesai';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TicketSource = 'guest' | 'in_app';
export type SlaState = 'ok' | 'warning' | 'breached';
export type InAppReportCategory =
  | 'akun'
  | 'permintaan_roster'
  | 'masalah_teknis'
  | 'ai_assistant'
  | 'lainnya';
export type LastLoginFilter = 'never' | '7d' | '30d' | 'older';
export type DirectoryRoleFilter = 'admin' | 'dosen' | 'mahasiswa';
export type DirectoryStatusFilter = 'active' | 'deactivated';

export const PIPELINE_STATUSES: readonly PipelineStatus[] = [
  'baru',
  'ditangani',
  'menunggu_pengguna',
  'selesai',
] as const;

export const PIPELINE_LABEL_KEYS: Readonly<Record<PipelineStatus, TranslationKey>> = {
  baru: 'adminCrm.pipeline.baru',
  ditangani: 'adminCrm.pipeline.ditangani',
  menunggu_pengguna: 'adminCrm.pipeline.menungguPengguna',
  selesai: 'adminCrm.pipeline.selesai',
};

export const PRIORITY_LABEL_KEYS: Readonly<Record<TicketPriority, TranslationKey>> = {
  low: 'adminCrm.priority.low',
  normal: 'adminCrm.priority.normal',
  high: 'adminCrm.priority.high',
  urgent: 'adminCrm.priority.urgent',
};

export const SOURCE_LABEL_KEYS: Readonly<Record<TicketSource, TranslationKey>> = {
  guest: 'adminCrm.source.guest',
  in_app: 'adminCrm.source.inApp',
};

export const REPORT_CATEGORY_LABEL_KEYS: Readonly<Record<InAppReportCategory, TranslationKey>> = {
  akun: 'adminCrm.reportCategory.akun',
  permintaan_roster: 'adminCrm.reportCategory.permintaanRoster',
  masalah_teknis: 'adminCrm.reportCategory.masalahTeknis',
  ai_assistant: 'adminCrm.reportCategory.aiAssistant',
  lainnya: 'adminCrm.reportCategory.lainnya',
};

export interface PipelineColumnMeta {
  id: PipelineStatus;
  labelKey: TranslationKey;
  descriptionKey: TranslationKey;
  readonly label: string;
  readonly description: string;
}

export const PIPELINE_COLUMNS: readonly PipelineColumnMeta[] = [
  {
    id: 'baru',
    labelKey: 'adminCrm.pipeline.baru',
    descriptionKey: 'adminCrm.pipeline.baruDesc',
    get label() {
      return defaultT(this.labelKey);
    },
    get description() {
      return defaultT(this.descriptionKey);
    },
  },
  {
    id: 'ditangani',
    labelKey: 'adminCrm.pipeline.ditangani',
    descriptionKey: 'adminCrm.pipeline.ditanganiDesc',
    get label() {
      return defaultT(this.labelKey);
    },
    get description() {
      return defaultT(this.descriptionKey);
    },
  },
  {
    id: 'menunggu_pengguna',
    labelKey: 'adminCrm.pipeline.menungguPengguna',
    descriptionKey: 'adminCrm.pipeline.menungguPenggunaDesc',
    get label() {
      return defaultT(this.labelKey);
    },
    get description() {
      return defaultT(this.descriptionKey);
    },
  },
  {
    id: 'selesai',
    labelKey: 'adminCrm.pipeline.selesai',
    descriptionKey: 'adminCrm.pipeline.selesaiDesc',
    get label() {
      return defaultT(this.labelKey);
    },
    get description() {
      return defaultT(this.descriptionKey);
    },
  },
] as const;

export const PIPELINE_LABEL_MAP: Record<PipelineStatus, string> = {
  get baru() {
    return defaultT('adminCrm.pipeline.baru');
  },
  get ditangani() {
    return defaultT('adminCrm.pipeline.ditangani');
  },
  get menunggu_pengguna() {
    return defaultT('adminCrm.pipeline.menungguPengguna');
  },
  get selesai() {
    return defaultT('adminCrm.pipeline.selesai');
  },
};

export const PRIORITY_LABEL_MAP: Record<TicketPriority, string> = {
  get low() {
    return defaultT('adminCrm.priority.low');
  },
  get normal() {
    return defaultT('adminCrm.priority.normal');
  },
  get high() {
    return defaultT('adminCrm.priority.high');
  },
  get urgent() {
    return defaultT('adminCrm.priority.urgent');
  },
};

export const SOURCE_LABEL_MAP: Record<TicketSource, string> = {
  get guest() {
    return defaultT('adminCrm.source.guest');
  },
  get in_app() {
    return defaultT('adminCrm.source.inApp');
  },
};

export const REPORT_CATEGORY_OPTIONS: ReadonlyArray<{
  id: InAppReportCategory;
  labelKey: TranslationKey;
  readonly label: string;
  lecturerOnly?: boolean;
}> = [
  {
    id: 'akun',
    labelKey: 'adminCrm.reportCategory.akun',
    get label() {
      return defaultT(this.labelKey);
    },
  },
  {
    id: 'permintaan_roster',
    labelKey: 'adminCrm.reportCategory.permintaanRoster',
    get label() {
      return defaultT(this.labelKey);
    },
    lecturerOnly: true,
  },
  {
    id: 'masalah_teknis',
    labelKey: 'adminCrm.reportCategory.masalahTeknis',
    get label() {
      return defaultT(this.labelKey);
    },
  },
  {
    id: 'ai_assistant',
    labelKey: 'adminCrm.reportCategory.aiAssistant',
    get label() {
      return defaultT(this.labelKey);
    },
  },
  {
    id: 'lainnya',
    labelKey: 'adminCrm.reportCategory.lainnya',
    get label() {
      return defaultT(this.labelKey);
    },
  },
] as const;

export const REPORT_CATEGORY_LABEL_MAP: Record<string, string> = {
  get akun() {
    return defaultT('adminCrm.reportCategory.akun');
  },
  get permintaan_roster() {
    return defaultT('adminCrm.reportCategory.permintaanRoster');
  },
  get masalah_teknis() {
    return defaultT('adminCrm.reportCategory.masalahTeknis');
  },
  get ai_assistant() {
    return defaultT('adminCrm.reportCategory.aiAssistant');
  },
  get lainnya() {
    return defaultT('adminCrm.reportCategory.lainnya');
  },
};

export interface SlaBadgeMeta {
  state: SlaState;
  labelKey: TranslationKey;
  label: string;
  badgeClass: string;
}

export function getSlaBadgeMeta(
  slaState: SlaState,
  pipelineStatus?: PipelineStatus,
  tFn: TranslateLike = defaultT
): SlaBadgeMeta {
  if (pipelineStatus === 'selesai') {
    const labelKey: TranslationKey = 'adminCrm.pipeline.selesai';
    return {
      state: 'ok',
      labelKey,
      label: tFn(labelKey),
      badgeClass: 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)]',
    };
  }
  if (slaState === 'breached') {
    const labelKey: TranslationKey = 'adminCrm.sla.breached';
    return {
      state: 'breached',
      labelKey,
      label: tFn(labelKey),
      badgeClass: 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/25',
    };
  }
  if (slaState === 'warning') {
    const labelKey: TranslationKey = 'adminCrm.sla.warning';
    return {
      state: 'warning',
      labelKey,
      label: tFn(labelKey),
      badgeClass: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/25',
    };
  }
  const labelKey: TranslationKey = 'adminCrm.sla.ok';
  return {
    state: 'ok',
    labelKey,
    label: tFn(labelKey),
    badgeClass: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/25',
  };
}

export function getPriorityBadgeClass(priority: TicketPriority): string {
  switch (priority) {
    case 'urgent':
      return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/25';
    case 'high':
      return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/25';
    case 'low':
      return 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)]';
    default:
      return 'bg-[var(--brand-tint-soft)] text-[var(--brand-text)] border border-[var(--brand-action)]/20';
  }
}

export function formatAgeMinutes(ageMinutes: number, tFn: TranslateLike = defaultT): string {
  const safe = Math.max(0, Math.floor(ageMinutes));
  if (safe < 1) return tFn('chat.time.justNow');
  if (safe < 60) return tFn('adminCrm.age.minutes', { minutes: safe });
  const hours = Math.floor(safe / 60);
  const remMins = safe % 60;
  if (hours < 24) {
    return remMins > 0
      ? tFn('adminCrm.age.hoursMinutes', { hours, minutes: remMins })
      : tFn('adminCrm.age.hours', { hours });
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0
    ? tFn('adminCrm.age.daysHours', { days, hours: remHours })
    : tFn('adminCrm.age.days', { count: days });
}

export const formatAgeMinutesIndonesian = formatAgeMinutes;

export function formatTicketAgeSince(
  iso: string,
  nowMs: number = Date.now(),
  tFn: TranslateLike = defaultT
): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '-';
  const mins = Math.max(0, Math.floor((nowMs - parsed) / 60_000));
  return formatAgeMinutes(mins, tFn);
}

export function formatSlaRemaining(
  slaDueAt: string | null,
  pipelineStatus: PipelineStatus,
  nowMs: number = Date.now(),
  tFn: TranslateLike = defaultT
): string {
  if (pipelineStatus === 'selesai') return tFn('adminCrm.sla.resolved');
  if (!slaDueAt) return tFn('adminCrm.sla.noLimit');
  const dueMs = Date.parse(slaDueAt);
  if (!Number.isFinite(dueMs)) return '-';
  const diffMins = Math.round((dueMs - nowMs) / 60_000);
  if (diffMins <= 0) {
    return tFn('adminCrm.sla.overdue', { duration: formatAgeMinutes(Math.abs(diffMins), tFn) });
  }
  return tFn('adminCrm.sla.remaining', { duration: formatAgeMinutes(diffMins, tFn) });
}

export const formatSlaRemainingIndonesian = formatSlaRemaining;

export interface AdminUsersFilterState {
  query: string;
  role: '' | DirectoryRoleFilter;
  status: '' | DirectoryStatusFilter;
  courseId: string;
  lastLogin: '' | LastLoginFilter;
  page: number;
  pageSize: number;
}

export const INITIAL_ADMIN_USERS_FILTERS: AdminUsersFilterState = {
  query: '',
  role: '',
  status: '',
  courseId: '',
  lastLogin: '',
  page: 1,
  pageSize: 25,
};

export type AdminUsersFilterAction =
  | { type: 'setQuery'; query: string }
  | { type: 'setRole'; role: '' | DirectoryRoleFilter }
  | { type: 'setStatus'; status: '' | DirectoryStatusFilter }
  | { type: 'setCourseId'; courseId: string }
  | { type: 'setLastLogin'; lastLogin: '' | LastLoginFilter }
  | { type: 'setPage'; page: number }
  | { type: 'setPageSize'; pageSize: number }
  | { type: 'reset' };

export function adminUsersFilterReducer(
  state: AdminUsersFilterState,
  action: AdminUsersFilterAction
): AdminUsersFilterState {
  switch (action.type) {
    case 'setQuery':
      return { ...state, query: action.query, page: 1 };
    case 'setRole':
      return { ...state, role: action.role, page: 1 };
    case 'setStatus':
      return { ...state, status: action.status, page: 1 };
    case 'setCourseId':
      return { ...state, courseId: action.courseId, page: 1 };
    case 'setLastLogin':
      return { ...state, lastLogin: action.lastLogin, page: 1 };
    case 'setPageSize':
      return {
        ...state,
        pageSize: Math.min(100, Math.max(1, Math.floor(action.pageSize))),
        page: 1,
      };
    case 'setPage':
      return { ...state, page: Math.max(1, Math.floor(action.page)) };
    case 'reset':
      return { ...INITIAL_ADMIN_USERS_FILTERS };
  }
}

export function buildAdminUsersQuery(
  params: Partial<{
    query: string;
    role: string;
    status: string;
    courseId: string;
    lastLogin: string;
    page: number;
    pageSize: number;
  }> = {}
): string {
  const sp = new URLSearchParams();
  if (params.query?.trim()) sp.set('query', params.query.trim());
  if (params.role?.trim()) sp.set('role', params.role.trim());
  if (params.status?.trim()) sp.set('status', params.status.trim());
  if (params.courseId?.trim()) sp.set('courseId', params.courseId.trim());
  if (params.lastLogin?.trim()) sp.set('lastLogin', params.lastLogin.trim());
  if (params.page !== undefined) sp.set('page', String(Math.max(1, Math.floor(params.page))));
  if (params.pageSize !== undefined) {
    sp.set('pageSize', String(Math.min(100, Math.max(1, Math.floor(params.pageSize)))));
  }
  return sp.toString();
}

export interface AdminTicketsQueryInput {
  status?: PipelineStatus | '';
  assignee?: string;
  source?: TicketSource | '';
  query?: string;
  page?: number;
  pageSize?: number;
}

export function buildAdminTicketsQuery(params: AdminTicketsQueryInput = {}): string {
  const sp = new URLSearchParams();
  if (params.status?.trim()) sp.set('status', params.status.trim());
  if (params.assignee?.trim()) sp.set('assignee', params.assignee.trim());
  if (params.source?.trim()) sp.set('source', params.source.trim());
  if (params.query?.trim()) sp.set('query', params.query.trim());
  if (params.page !== undefined) sp.set('page', String(Math.max(1, Math.floor(params.page))));
  if (params.pageSize !== undefined) {
    sp.set('pageSize', String(Math.min(100, Math.max(1, Math.floor(params.pageSize)))));
  }
  return sp.toString();
}

export function groupTicketsByPipeline<T extends { pipelineStatus: PipelineStatus }>(
  tickets: readonly T[]
): Record<PipelineStatus, T[]> {
  const grouped: Record<PipelineStatus, T[]> = {
    baru: [],
    ditangani: [],
    menunggu_pengguna: [],
    selesai: [],
  };
  for (const ticket of tickets) {
    if (ticket.pipelineStatus in grouped) {
      grouped[ticket.pipelineStatus].push(ticket);
    }
  }
  return grouped;
}

export function getInitialsFromName(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'PG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
