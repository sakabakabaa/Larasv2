export type StoredGuestStatus = 'open' | 'held' | 'resolved';
export type PipelineStatus = 'baru' | 'ditangani' | 'menunggu_pengguna' | 'selesai';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TicketSource = 'guest' | 'in_app';
export type SlaState = 'ok' | 'warning' | 'breached';

export const PIPELINE_STATUSES: readonly PipelineStatus[] = [
  'baru',
  'ditangani',
  'menunggu_pengguna',
  'selesai',
] as const;

export const TICKET_PRIORITIES: readonly TicketPriority[] = [
  'low',
  'normal',
  'high',
  'urgent',
] as const;

export const TICKET_SOURCES: readonly TicketSource[] = ['guest', 'in_app'] as const;

export const IN_APP_REPORT_CATEGORIES = [
  'akun',
  'permintaan_roster',
  'masalah_teknis',
  'ai_assistant',
  'lainnya',
] as const;
export type InAppReportCategory = (typeof IN_APP_REPORT_CATEGORIES)[number];

export const SUPPORT_SLA_HOURS = 24;
export const SUPPORT_SLA_WARNING_HOURS = 6;

export function isPipelineStatus(value: unknown): value is PipelineStatus {
  return typeof value === 'string' && (PIPELINE_STATUSES as readonly string[]).includes(value);
}

export function isTicketPriority(value: unknown): value is TicketPriority {
  return typeof value === 'string' && (TICKET_PRIORITIES as readonly string[]).includes(value);
}

export function isTicketSource(value: unknown): value is TicketSource {
  return typeof value === 'string' && (TICKET_SOURCES as readonly string[]).includes(value);
}

export function isInAppReportCategory(value: unknown): value is InAppReportCategory {
  return (
    typeof value === 'string' &&
    (IN_APP_REPORT_CATEGORIES as readonly string[]).includes(value)
  );
}

export function guestVisibleStatus(
  status: StoredGuestStatus,
  pipelineStatus?: PipelineStatus | null
): 'open' | 'resolved' {
  if (pipelineStatus === 'selesai') return 'resolved';
  return status === 'resolved' ? 'resolved' : 'open';
}

export function computeSlaState(
  slaDueAt: Date | null | undefined,
  pipelineStatus: PipelineStatus | string,
  now: Date = new Date()
): SlaState {
  if (pipelineStatus === 'selesai') return 'ok';
  if (!slaDueAt) return 'ok';
  const remainingMs = slaDueAt.getTime() - now.getTime();
  if (remainingMs <= 0) return 'breached';
  if (remainingMs <= SUPPORT_SLA_WARNING_HOURS * 60 * 60 * 1000) return 'warning';
  return 'ok';
}

export function supportJsonSize(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}

export function statusForNewThread(openThreadCount: number): 'open' | 'held' {
  return openThreadCount >= 3 ? 'held' : 'open';
}

export function lecturerOwnsStudentThread(studentId: string | null, enrolledStudentIds: ReadonlySet<string>): boolean {
  return Boolean(studentId && enrolledStudentIds.has(studentId));
}
