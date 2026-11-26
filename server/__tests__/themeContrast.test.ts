import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  THEME_TOKENS,
  evaluateThemeContrast,
  ThemeTokenName,
} from '../../src/utils/contrast.ts';

function parseCssBlock(css: string, selectorRegex: RegExp): Record<string, string> {
  const match = css.match(selectorRegex);
  assert.ok(match, `Could not find CSS block matching ${selectorRegex}`);
  const body = match[1];
  const vars: Record<string, string> = {};
  for (const line of body.split('\n')) {
    const m = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (m) {
      vars[m[1]] = m[2].trim();
    }
  }
  return vars;
}

test('THEME_TOKENS matches src/index.css light and dark variables', () => {
  const cssPath = path.resolve(process.cwd(), 'src/index.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  const lightVars = parseCssBlock(css, /:root\s*\{([\s\S]*?)\n\s*\}/);
  const darkVars = parseCssBlock(css, /\.dark,\s*\n\s*\[data-theme="dark"\]\s*\{([\s\S]*?)\n\s*\}/);

  for (const [key, expected] of Object.entries(THEME_TOKENS.light) as [ThemeTokenName, string][]) {
    assert.equal(lightVars[key], expected, `Light CSS var ${key} out of sync with contrast.ts`);
  }
  for (const [key, expected] of Object.entries(THEME_TOKENS.dark) as [ThemeTokenName, string][]) {
    assert.equal(darkVars[key], expected, `Dark CSS var ${key} out of sync with contrast.ts`);
  }
});

test('All documented light theme text/background token pairs meet WCAG AA contrast', () => {
  const results = evaluateThemeContrast('light');
  const failures = results.filter((r) => !r.pass);
  assert.equal(
    failures.length,
    0,
    `Light theme WCAG AA contrast failures:\n${failures
      .map((f) => `- ${f.pair.label} (${f.pair.fg} on ${f.pair.bg}): ${f.ratio.toFixed(2)}:1 < ${f.pair.minRatio}:1`)
      .join('\n')}`
  );
});

test('All documented dark theme text/background token pairs meet WCAG AA contrast', () => {
  const results = evaluateThemeContrast('dark');
  const failures = results.filter((r) => !r.pass);
  assert.equal(
    failures.length,
    0,
    `Dark theme WCAG AA contrast failures:\n${failures
      .map((f) => `- ${f.pair.label} (${f.pair.fg} on ${f.pair.bg}): ${f.ratio.toFixed(2)}:1 < ${f.pair.minRatio}:1`)
      .join('\n')}`
  );
});
