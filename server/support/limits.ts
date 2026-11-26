type Bucket = { hits: number[] };
export class MemoryLimiter {
  private buckets = new Map<string, Bucket>();
  constructor(private readonly maxKeys = 20_000, private readonly now = () => Date.now()) {}
  consume(key: string, max: number, windowMs: number): boolean {
    const now = this.now();
    const cutoff = now - windowMs;
    const bucket = this.buckets.get(key) ?? { hits: [] };
    bucket.hits = bucket.hits.filter((time) => time > cutoff);
    if (bucket.hits.length >= max) { this.buckets.set(key, bucket); return false; }
    bucket.hits.push(now);
    this.buckets.delete(key);
    this.buckets.set(key, bucket);
    while (this.buckets.size > this.maxKeys) this.buckets.delete(this.buckets.keys().next().value as string);
    return true;
  }
  consumeAll(limits: Array<{ key: string; max: number; windowMs: number }>): boolean {
    const now = this.now();
    for (const { key, max, windowMs } of limits) {
      const bucket = this.buckets.get(key);
      if (bucket && bucket.hits.filter((time) => time > now - windowMs).length >= max) return false;
    }
    for (const { key, max, windowMs } of limits) {
      if (!this.consume(key, max, windowMs)) return false;
    }
    return true;
  }
}
