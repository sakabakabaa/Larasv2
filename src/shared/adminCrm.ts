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

export interface PipelineColumnMeta {
  id: PipelineStatus;
  label: string;
  description: string;
}

export const PIPELINE_COLUMNS: readonly PipelineColumnMeta[] = [
  {
    id: 'baru',
    label: 'Baru',
    description: 'Tiket masuk & belum ditindaklanjuti',
  },
  {
    id: 'ditangani',
    label: 'Ditangani',
    description: 'Sedang diproses tim administrator',
  },
  {
    id: 'menunggu_pengguna',
    label: 'Menunggu pengguna',
    description: 'Sudah dibalas, menunggu tanggapan pelapor',
  },
  {
    id: 'selesai',
    label: 'Selesai',
    description: 'Kendala telah dituntaskan',
  },
] as const;

export const PIPELINE_LABEL_MAP: Record<PipelineStatus, string> = {
  baru: 'Baru',
  ditangani: 'Ditangani',
  menunggu_pengguna: 'Menunggu pengguna',
  selesai: 'Selesai',
};

export const PRIORITY_LABEL_MAP: Record<TicketPriority, string> = {
  low: 'Rendah',
  normal: 'Normal',
  high: 'Tinggi',
  urgent: 'Mendesak',
};

export const SOURCE_LABEL_MAP: Record<TicketSource, string> = {
  guest: 'Tamu',
  in_app: 'Dalam aplikasi',
};

export const REPORT_CATEGORY_OPTIONS: ReadonlyArray<{
  id: InAppReportCategory;
  label: string;
  lecturerOnly?: boolean;
}> = [
  { id: 'akun', label: 'Akun & Akses' },
  { id: 'permintaan_roster', label: 'Permintaan Roster NIM', lecturerOnly: true },
  { id: 'masalah_teknis', label: 'Masalah Teknis' },
  { id: 'ai_assistant', label: 'Asisten AI' },
  { id: 'lainnya', label: 'Lainnya' },
] as const;

export const REPORT_CATEGORY_LABEL_MAP: Record<string, string> = {
  akun: 'Akun & Akses',
  permintaan_roster: 'Permintaan Roster NIM',
  masalah_teknis: 'Masalah Teknis',
  ai_assistant: 'Asisten AI',
  lainnya: 'Lainnya',
};

export interface SlaBadgeMeta {
  state: SlaState;
  label: string;
  badgeClass: string;
}

export function getSlaBadgeMeta(slaState: SlaState, pipelineStatus?: PipelineStatus): SlaBadgeMeta {
  if (pipelineStatus === 'selesai') {
    return {
      state: 'ok',
      label: 'Selesai',
      badgeClass: 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)]',
    };
  }
  if (slaState === 'breached') {
    return {
      state: 'breached',
      label: 'Lewat SLA',
      badgeClass: 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/25',
    };
  }
  if (slaState === 'warning') {
    return {
      state: 'warning',
      label: 'Dekat batas SLA',
      badgeClass: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/25',
    };
  }
  return {
    state: 'ok',
    label: 'Dalam SLA',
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

export function formatAgeMinutesIndonesian(ageMinutes: number): string {
  const safe = Math.max(0, Math.floor(ageMinutes));
  if (safe < 1) return 'Baru saja';
  if (safe < 60) return `${safe} mnt`;
  const hours = Math.floor(safe / 60);
  const remMins = safe % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours} jam ${remMins} mnt` : `${hours} jam`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} hr ${remHours} jam` : `${days} hari`;
}

export function formatTicketAgeSince(iso: string, nowMs: number = Date.now()): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '-';
  const mins = Math.max(0, Math.floor((nowMs - parsed) / 60_000));
  return formatAgeMinutesIndonesian(mins);
}

export function formatSlaRemainingIndonesian(
  slaDueAt: string | null,
  pipelineStatus: PipelineStatus,
  nowMs: number = Date.now()
): string {
  if (pipelineStatus === 'selesai') return 'Tuntas';
  if (!slaDueAt) return 'Tanpa batas';
  const dueMs = Date.parse(slaDueAt);
  if (!Number.isFinite(dueMs)) return '-';
  const diffMins = Math.round((dueMs - nowMs) / 60_000);
  if (diffMins <= 0) {
    return `Terlambat ${formatAgeMinutesIndonesian(Math.abs(diffMins))}`;
  }
  return `Sisa ${formatAgeMinutesIndonesian(diffMins)}`;
}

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
