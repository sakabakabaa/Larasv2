import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFETTI_BURST_DURATION_MS,
  createConfettiBurstParticles,
  hasActiveConfettiParticles,
  shouldAutoTriggerCelebration,
  stepConfettiParticle,
} from '../confetti.ts';
import { isPerfectScoreAchievement } from '../notifications.ts';

function makeDeterministicRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('createConfettiBurstParticles spawns bounded particles with valid shapes, colors, and opacity', () => {
  const particles = createConfettiBurstParticles(1280, 720, {
    count: 60,
    colors: ['#15803d', '#b3261e', '#d97706'],
    rng: makeDeterministicRng(7),
  });

  assert.equal(particles.length, 60);
  for (const p of particles) {
    assert.ok(p.x >= 0 && p.x <= 1280);
    assert.ok(p.y >= 0 && p.y <= 720);
    assert.equal(p.ageMs, 0);
    assert.equal(p.opacity, 1);
    assert.ok(p.lifeMs >= 1900 && p.lifeMs <= CONFETTI_BURST_DURATION_MS);
    assert.ok(['rect', 'ribbon', 'circle'].includes(p.shape));
    assert.ok(['#15803d', '#b3261e', '#d97706'].includes(p.color));
  }
});

test('stepConfettiParticle applies gravity/drag and fades cleanly to zero before termination', () => {
  const [initial] = createConfettiBurstParticles(1024, 768, {
    count: 12,
    rng: makeDeterministicRng(99),
  });

  // Step halfway through life: opacity stays 1, velocity pulled downward by gravity
  let p = initial;
  for (let i = 0; i < 30; i++) {
    p = stepConfettiParticle(p, 16);
  }
  assert.ok(p.ageMs > 0);
  assert.ok(p.vy > initial.vy);
  assert.equal(p.opacity, 1);

  // Step past full lifespan: opacity drops cleanly to 0 and burst terminates
  let particles = createConfettiBurstParticles(1024, 768, {
    count: 24,
    rng: makeDeterministicRng(99),
  });
  assert.equal(hasActiveConfettiParticles(particles, 768), true);

  for (let i = 0; i < 180; i++) {
    particles = particles.map((item) => stepConfettiParticle(item, 16));
  }
  assert.equal(hasActiveConfettiParticles(particles, 768), false);
});

test('shouldAutoTriggerCelebration enforces once-per-target and prefers-reduced-motion rules', () => {
  assert.equal(
    shouldAutoTriggerCelebration({
      studentId: 'stu-1',
      targetKey: 'assignment:asg-1',
      celebratedTargets: {},
      prefersReducedMotion: false,
    }),
    true
  );

  // Already celebrated -> do not auto-trigger again
  assert.equal(
    shouldAutoTriggerCelebration({
      studentId: 'stu-1',
      targetKey: 'assignment:asg-1',
      celebratedTargets: { 'assignment:asg-1': '2026-11-30T08:00:00.000Z' },
      prefersReducedMotion: false,
    }),
    false
  );

  // Different live session target -> triggers once
  assert.equal(
    shouldAutoTriggerCelebration({
      studentId: 'stu-1',
      targetKey: 'live_session:live-3',
      celebratedTargets: { 'assignment:asg-1': '2026-11-30T08:00:00.000Z' },
      prefersReducedMotion: false,
    }),
    true
  );

  // Reduced motion enabled -> never auto-triggers burst
  assert.equal(
    shouldAutoTriggerCelebration({
      studentId: 'stu-1',
      targetKey: 'assignment:asg-2',
      celebratedTargets: {},
      prefersReducedMotion: true,
    }),
    false
  );

  // Unreleased or provisional 100% live-class/assignment scores never qualify
  assert.equal(
    isPerfectScoreAchievement({ released: false, score: 100, maxPoints: 100 }),
    false
  );
  assert.equal(
    isPerfectScoreAchievement({ released: true, score: 100, maxPoints: 100, provisional: true }),
    false
  );
  assert.equal(
    isPerfectScoreAchievement({ released: true, score: 100, maxPoints: 100, provisional: false }),
    true
  );
});
