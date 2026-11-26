import { toApiError } from './types';

export interface CacheEntry<T> {
  value: T;
  updatedAt: number;
}

export interface SwrOptions<T> {
  ttlMs?: number;
  onRevalidate?: (freshValue: T) => void;
  onRevalidateError?: (error: unknown) => void;
}

export type SwrAuthErrorListener = (error: unknown, key: string) => void;

function isAuthOrForbiddenError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as { status?: unknown; code?: unknown };
  if (candidate.status === 401 || candidate.status === 403) {
    return true;
  }
  if (candidate.code === 'UNAUTHORIZED' || candidate.code === 'FORBIDDEN') {
    return true;
  }
  if (error instanceof Error) {
    const normalized = toApiError(error);
    return (
      normalized.status === 401 ||
      normalized.status === 403 ||
      normalized.code === 'UNAUTHORIZED' ||
      normalized.code === 'FORBIDDEN'
    );
  }
  return false;
}

export class SwrCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly authErrorListeners = new Set<SwrAuthErrorListener>();
  private readonly defaultTtlMs: number;

  constructor(defaultTtlMs = 30_000) {
    this.defaultTtlMs = defaultTtlMs;
  }

  onAuthError(listener: SwrAuthErrorListener): () => void {
    this.authErrorListeners.add(listener);
    return () => {
      this.authErrorListeners.delete(listener);
    };
  }

  get<T>(key: string): CacheEntry<T> | undefined {
    return this.store.get(key) as CacheEntry<T> | undefined;
  }

  set<T>(key: string, value: T): void {
    this.store.set(key, { value, updatedAt: Date.now() });
  }

  invalidate(keyOrPrefix: string): number {
    let removed = 0;
    for (const key of this.store.keys()) {
      if (key === keyOrPrefix || key.startsWith(keyOrPrefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
    this.inflight.clear();
  }

  async getOrFetch<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: SwrOptions<T> = {}
  ): Promise<T> {
    const ttlMs = options.ttlMs ?? this.defaultTtlMs;
    const cached = this.get<T>(key);

    if (cached) {
      const age = Date.now() - cached.updatedAt;
      if (age <= ttlMs) {
        return cached.value;
      }
      // Stale-while-revalidate: return stale immediately and refresh in background
      if (!this.inflight.has(key)) {
        const bg = fetcher()
          .then((fresh) => {
            this.set(key, fresh);
            options.onRevalidate?.(fresh);
            return fresh;
          })
          .catch((error) => {
            if (isAuthOrForbiddenError(error)) {
              this.store.delete(key);
              options.onRevalidateError?.(error);
              for (const listener of this.authErrorListeners) {
                listener(error, key);
              }
            }
            return cached.value;
          })
          .finally(() => {
            this.inflight.delete(key);
          });
        this.inflight.set(key, bg);
      }
      return cached.value;
    }

    const existing = this.inflight.get(key) as Promise<T> | undefined;
    if (existing) return existing;

    const promise = fetcher()
      .then((fresh) => {
        this.set(key, fresh);
        return fresh;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, promise);
    return promise;
  }
}

export const swrCache = new SwrCache();
