export interface CacheEntry<T> {
  value: T;
  updatedAt: number;
}

export interface SwrOptions<T> {
  ttlMs?: number;
  onRevalidate?: (freshValue: T) => void;
}

export class SwrCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly defaultTtlMs: number;

  constructor(defaultTtlMs = 30_000) {
    this.defaultTtlMs = defaultTtlMs;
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
          .catch(() => cached.value)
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
