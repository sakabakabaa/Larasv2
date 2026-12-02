import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildDotMatrixLayout,
  computeDotBlinkTiming,
  normalizeDotMatrixCode,
} from '../dotMatrixFont';

describe('normalizeDotMatrixCode', () => {
  it('uppercases and collapses extra whitespace', () => {
    assert.equal(normalizeDotMatrixCode('  psyc   215  '), 'PSYC 215');
    assert.equal(normalizeDotMatrixCode('data-101'), 'DATA-101');
  });

  it('strips unsupported characters and falls back cleanly when empty', () => {
    assert.equal(normalizeDotMatrixCode('ECON 102!@#'), 'ECON 102');
    assert.equal(normalizeDotMatrixCode('   '), 'CRS');
    assert.equal(normalizeDotMatrixCode('???'), 'CRS');
  });

  it('clamps very long codes cleanly without trailing space', () => {
    assert.equal(normalizeDotMatrixCode('ABCDEFGH 123456', 10), 'ABCDEFGH 1');
    assert.equal(normalizeDotMatrixCode('ABCD 12345', 5), 'ABCD');
  });
});

describe('buildDotMatrixLayout', () => {
  it('generates bounded positive coordinates for standard course codes', () => {
    for (const code of ['PSYC 215', 'DATA 101', 'ECON 102', 'GER 201']) {
      const layout = buildDotMatrixLayout(code);
      assert.equal(layout.text, code);
      assert.ok(layout.dots.length > 120, `expected >120 dots (2x2 bold) for ${code}`);
      assert.ok(layout.width > layout.height, `expected landscape ratio for ${code}`);
      for (const dot of layout.dots) {
        assert.ok(dot.cx >= layout.dotRadius && dot.cx <= layout.width);
        assert.ok(dot.cy >= layout.dotRadius && dot.cy <= layout.height);
      }
    }
  });

  it('expands each stroke cell into 2x2 dots by default while keeping 1-wide optional', () => {
    const single = buildDotMatrixLayout('JR242', { strokeScale: 1 });
    const double = buildDotMatrixLayout('JR242', { strokeScale: 2 });
    assert.equal(double.dots.length, single.dots.length * 4);
    assert.ok(Math.abs(double.height - single.height) < 4);
  });

  it('keeps spacing proportional between codes with and without spaces', () => {
    const spaced = buildDotMatrixLayout('PSYC 215');
    const compact = buildDotMatrixLayout('PSYC215');
    assert.ok(spaced.width > compact.width);
    assert.equal(spaced.dots.length, compact.dots.length);
  });
});

describe('computeDotBlinkTiming', () => {
  it('deterministically picks a rare subset of dots with long staggered cycles', () => {
    let blinkingCount = 0;
    const total = 200;
    for (let i = 0; i < total; i++) {
      const a = computeDotBlinkTiming('JR242', i);
      const b = computeDotBlinkTiming('JR242', i);
      assert.deepEqual(a, b);
      if (a) {
        blinkingCount++;
        assert.ok(a.durationSec >= 9 && a.durationSec <= 25);
        assert.ok(a.delaySec <= 0 && Math.abs(a.delaySec) <= a.durationSec);
      }
    }
    assert.ok(blinkingCount >= 30 && blinkingCount <= 90, `expected rare subset, got ${blinkingCount}/${total}`);
  });
});
