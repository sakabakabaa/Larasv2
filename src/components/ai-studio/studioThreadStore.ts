import type { StudioChatTurn, StudioThread } from './studioTypes';

const MAX_THREADS_PER_COURSE = 25;
const MAX_TURNS_PER_THREAD = 60;

export function getStudioThreadsStorageKey(userId: string | undefined, courseId: string): string {
  return `laras:ai-studio:v2:${userId ?? 'anon'}:${courseId}`;
}

export function deriveThreadTitleFromPrompt(prompt: string, fallback = 'Obrolan baru'): string {
  const clean = prompt.trim().replace(/\s+/g, ' ');
  if (!clean) return fallback;
  return clean.length > 48 ? `${clean.slice(0, 48).trimEnd()}…` : clean;
}

const DEFAULT_THREAD_TITLE_ID = 'Obrolan baru';

/** The default title is stored in Indonesian; show it in the reader's language. */
export function displayThreadTitle(title: string, isEn: boolean): string {
  if (isEn && title === DEFAULT_THREAD_TITLE_ID) return 'New chat';
  return title;
}

export function createEmptyStudioThread(courseId: string, title = 'Obrolan baru'): StudioThread {
  const now = new Date().toISOString();
  return {
    id: `thr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    courseId,
    title,
    createdAt: now,
    updatedAt: now,
    pinnedFileIds: [],
    pinnedRpsWeeks: [],
    turns: [],
  };
}

export function loadStudioThreads(userId: string | undefined, courseId: string): StudioThread[] {
  if (typeof window === 'undefined' || !courseId) return [];
  const key = getStudioThreadsStorageKey(userId, courseId);
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (item): item is StudioThread =>
              Boolean(item) &&
              typeof item.id === 'string' &&
              typeof item.title === 'string' &&
              Array.isArray(item.turns)
          )
          .map((item) => ({
            ...item,
            courseId: item.courseId || courseId,
            pinnedFileIds: Array.isArray(item.pinnedFileIds) ? item.pinnedFileIds : [],
            pinnedRpsWeeks: Array.isArray(item.pinnedRpsWeeks) ? item.pinnedRpsWeeks : [],
            turns: item.turns.slice(-MAX_TURNS_PER_THREAD),
          }))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      }
    }

    // One-time migration from legacy v1 single-thread storage
    const legacyKey = `laras:ai-chat:v1:${userId ?? 'anon'}:${courseId}`;
    const legacyRaw = window.localStorage.getItem(legacyKey);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      if (Array.isArray(legacyParsed)) {
        const userTurns = legacyParsed.filter(
          (t): t is StudioChatTurn =>
            Boolean(t) &&
            (t.role === 'dosen' || t.role === 'ai') &&
            typeof t.text === 'string' &&
            t.id !== 'init-1'
        );
        if (userTurns.length > 0) {
          const firstPrompt = userTurns.find((t) => t.role === 'dosen')?.text ?? '';
          const migrated = createEmptyStudioThread(
            courseId,
            deriveThreadTitleFromPrompt(firstPrompt)
          );
          migrated.turns = userTurns.slice(-MAX_TURNS_PER_THREAD);
          return [migrated];
        }
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return [];
}

export function saveStudioThreads(
  userId: string | undefined,
  courseId: string,
  threads: StudioThread[]
): void {
  if (typeof window === 'undefined' || !courseId) return;
  const key = getStudioThreadsStorageKey(userId, courseId);
  try {
    const trimmed = threads
      .slice(0, MAX_THREADS_PER_COURSE)
      .map((t) => ({
        ...t,
        turns: t.turns.slice(-MAX_TURNS_PER_THREAD),
      }));
    window.localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

export type ThreadDateBucket = 'today' | 'yesterday' | 'earlier';

export function bucketThreadsByDate(
  threads: readonly StudioThread[],
  now: Date = new Date()
): Record<ThreadDateBucket, StudioThread[]> {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  const result: Record<ThreadDateBucket, StudioThread[]> = {
    today: [],
    yesterday: [],
    earlier: [],
  };

  for (const thread of threads) {
    const ts = Date.parse(thread.updatedAt);
    if (!Number.isFinite(ts) || ts >= startOfToday) {
      result.today.push(thread);
    } else if (ts >= startOfYesterday) {
      result.yesterday.push(thread);
    } else {
      result.earlier.push(thread);
    }
  }
  return result;
}
