export type ConfettiShape = 'rect' | 'ribbon' | 'circle';

export interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  rotation: number;
  vRotation: number;
  tilt: number;
  vTilt: number;
  color: string;
  shape: ConfettiShape;
  ageMs: number;
  lifeMs: number;
  opacity: number;
}

export const CONFETTI_BURST_DURATION_MS = 2600;
export const DEFAULT_CONFETTI_PARTICLE_COUNT = 76;

export const DEFAULT_CONFETTI_COLORS: readonly string[] = [
  '#15803d', // semantic success emerald
  '#b3261e', // Laras crimson brand accent
  '#d97706', // warm amber
  '#0284c7', // sky info
  '#16a34a', // bright leaf green
  '#f59e0b', // golden highlight
];

const SHAPES: readonly ConfettiShape[] = ['rect', 'ribbon', 'circle'];

/**
 * Generates a balanced celebratory burst of confetti particles launching from
 * dual upper-side cannons plus a gentle center crown arc across the viewport.
 */
export function createConfettiBurstParticles(
  viewportWidth: number,
  viewportHeight: number,
  options?: {
    count?: number;
    colors?: readonly string[];
    rng?: () => number;
  }
): ConfettiParticle[] {
  const width = Math.max(320, Number.isFinite(viewportWidth) ? viewportWidth : 1024);
  const height = Math.max(320, Number.isFinite(viewportHeight) ? viewportHeight : 768);
  const count = Math.max(12, Math.min(160, Math.round(options?.count ?? DEFAULT_CONFETTI_PARTICLE_COUNT)));
  const palette =
    options?.colors && options.colors.length > 0 ? options.colors : DEFAULT_CONFETTI_COLORS;
  const rng = options?.rng ?? Math.random;

  const origins = [
    { x: width * 0.22, y: height * 0.18, angleCenter: -Math.PI * 0.32, spread: 0.95 },
    { x: width * 0.5, y: height * 0.14, angleCenter: -Math.PI * 0.5, spread: 1.25 },
    { x: width * 0.78, y: height * 0.18, angleCenter: -Math.PI * 0.68, spread: 0.95 },
  ];

  const particles: ConfettiParticle[] = [];
  for (let i = 0; i < count; i++) {
    const origin = origins[i % origins.length];
    const angle = origin.angleCenter + (rng() - 0.5) * origin.spread;
    const speed = 260 + rng() * 340; // px per second
    const shape = SHAPES[i % SHAPES.length];
    const baseSize = shape === 'circle' ? 5 + rng() * 3 : 6 + rng() * 4;
    const aspect = shape === 'ribbon' ? 2.2 : shape === 'rect' ? 1.45 : 1;

    particles.push({
      x: origin.x + (rng() - 0.5) * 24,
      y: origin.y + (rng() - 0.5) * 16,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 40,
      width: baseSize,
      height: baseSize * aspect,
      rotation: rng() * Math.PI * 2,
      vRotation: (rng() - 0.5) * 9,
      tilt: rng() * Math.PI * 2,
      vTilt: 4 + rng() * 6,
      color: palette[i % palette.length],
      shape,
      ageMs: 0,
      lifeMs: 1900 + rng() * (CONFETTI_BURST_DURATION_MS - 1900),
      opacity: 1,
    });
  }

  return particles;
}

/**
 * Advances a single confetti particle by `dtMs` milliseconds using lightweight
 * gravity, air drag, gentle horizontal flutter, and smooth end-of-life fade-out.
 */
export function stepConfettiParticle(
  particle: ConfettiParticle,
  dtMs: number
): ConfettiParticle {
  const safeDtMs = Math.max(0, Math.min(64, Number.isFinite(dtMs) ? dtMs : 16));
  const dt = safeDtMs / 1000;
  const gravity = 520; // px / s^2
  const drag = Math.pow(0.985, safeDtMs / 16.67);

  const nextAge = particle.ageMs + safeDtMs;
  const nextTilt = particle.tilt + particle.vTilt * dt;
  const flutterVx = Math.sin(nextTilt) * 18;
  const nextVx = particle.vx * drag;
  const nextVy = particle.vy * drag + gravity * dt;

  const progress = particle.lifeMs > 0 ? nextAge / particle.lifeMs : 1;
  let opacity = 1;
  if (progress >= 1) {
    opacity = 0;
  } else if (progress > 0.65) {
    opacity = Math.max(0, 1 - (progress - 0.65) / 0.35);
  }

  return {
    ...particle,
    x: particle.x + (nextVx + flutterVx) * dt,
    y: particle.y + nextVy * dt,
    vx: nextVx,
    vy: nextVy,
    rotation: particle.rotation + particle.vRotation * dt,
    tilt: nextTilt,
    ageMs: nextAge,
    opacity,
  };
}

/** Returns true while at least one confetti particle is still visible on screen. */
export function hasActiveConfettiParticles(
  particles: ReadonlyArray<ConfettiParticle>,
  viewportHeight: number
): boolean {
  const boundY = (Number.isFinite(viewportHeight) ? viewportHeight : 800) + 48;
  return particles.some(
    (p) => p.opacity > 0.01 && p.ageMs < p.lifeMs && p.y < boundY
  );
}

/**
 * Pure gating helper for automatic once-per-item celebration bursts.
 */
export function shouldAutoTriggerCelebration(params: {
  studentId: string;
  targetKey: string;
  celebratedTargets: Readonly<Record<string, string>>;
  prefersReducedMotion: boolean;
}): boolean {
  if (!params.studentId || !params.targetKey) return false;
  if (params.prefersReducedMotion) return false;
  return !params.celebratedTargets[params.targetKey];
}
