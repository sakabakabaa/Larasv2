export type LatencyRoute = 'start' | 'poll' | 'message';
const config: Record<LatencyRoute, { seed: number; min: number; max: number }> = {
  start: { seed: 120, min: 40, max: 1500 }, poll: { seed: 25, min: 5, max: 1500 }, message: { seed: 25, min: 5, max: 1500 },
};
const averages = new Map<LatencyRoute, number>(Object.entries(config).map(([key, value]) => [key as LatencyRoute, value.seed]));
export function recordKnownLatency(route: LatencyRoute, elapsed: number): number {
  const c = config[route];
  const avg = Math.max(c.min, Math.min(c.max, 0.2 * Math.max(0, elapsed) + 0.8 * (averages.get(route) ?? c.seed)));
  averages.set(route, avg);
  return avg;
}
export async function padUnknownLatency(route: LatencyRoute, startedAt: number): Promise<void> {
  const target = averages.get(route) ?? config[route].seed;
  const jittered = target * (0.85 + Math.random() * 0.3);
  const remaining = jittered - (performance.now() - startedAt);
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
}
