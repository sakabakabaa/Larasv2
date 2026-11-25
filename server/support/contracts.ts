export type StoredGuestStatus = 'open' | 'held' | 'resolved';
export function guestVisibleStatus(status: StoredGuestStatus): 'open' | 'resolved' {
  return status === 'resolved' ? 'resolved' : 'open';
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
