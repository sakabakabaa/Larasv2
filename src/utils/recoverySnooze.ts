// Per-user local 3-day snooze for the skippable student recovery email prompt.
// Pure functions accept injectable Storage and timestamp for deterministic unit tests.

export const RECOVERY_SNOOZE_DAYS = 3;
export const RECOVERY_SNOOZE_MS = RECOVERY_SNOOZE_DAYS * 24 * 60 * 60 * 1000;

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function getRecoverySnoozeKey(userId: string): string {
  return `larasv2:recovery-snooze:${userId}`;
}

function resolveDefaultStorage(): MinimalStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access restrictions
  }
  return null;
}

export function isRecoveryPromptSnoozed(
  userId: string,
  storage: MinimalStorage | null = resolveDefaultStorage(),
  now: number = Date.now()
): boolean {
  if (!userId || !storage) return false;
  try {
    const raw = storage.getItem(getRecoverySnoozeKey(userId));
    if (!raw) return false;
    const until = Number(raw);
    if (!Number.isFinite(until)) return false;
    if (until <= now) {
      storage.removeItem(getRecoverySnoozeKey(userId));
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function snoozeRecoveryPrompt(
  userId: string,
  storage: MinimalStorage | null = resolveDefaultStorage(),
  now: number = Date.now()
): number {
  const until = now + RECOVERY_SNOOZE_MS;
  if (!userId || !storage) return until;
  try {
    storage.setItem(getRecoverySnoozeKey(userId), String(until));
  } catch {
    // ignore quota / restricted storage errors
  }
  return until;
}

export function clearRecoverySnooze(
  userId: string,
  storage: MinimalStorage | null = resolveDefaultStorage()
): void {
  if (!userId || !storage) return;
  try {
    storage.removeItem(getRecoverySnoozeKey(userId));
  } catch {
    // ignore
  }
}
