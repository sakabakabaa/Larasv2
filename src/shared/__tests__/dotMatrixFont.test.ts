import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildDotMatrixLayout,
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
      assert.ok(layout.dots.length > 30, `expected >30 dots for ${code}`);
      assert.ok(layout.width > layout.height, `expected landscape ratio for ${code}`);
      for (const dot of layout.dots) {
        assert.ok(dot.cx >= layout.dotRadius && dot.cx <= layout.width);
        assert.ok(dot.cy >= layout.dotRadius && dot.cy <= layout.height);
      }
    }
  });

  it('keeps spacing proportional between codes with and without spaces', () => {
    const spaced = buildDotMatrixLayout('PSYC 215');
    const compact = buildDotMatrixLayout('PSYC215');
    assert.ok(spaced.width > compact.width);
    assert.equal(spaced.dots.length, compact.dots.length);
  });
});
