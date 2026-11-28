import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PAIR_MATCH_COLUMNS_MIN_WIDTH,
  SORT_LIST_INLINE_MIN_WIDTH,
  TWO_COL_ROW_MIN_WIDTH,
  getPairMatchLayoutMode,
  getSortListLayoutMode,
  shouldUseTwoColumnRow,
} from '../../src/shared/responsiveElementLayout.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('getPairMatchLayoutMode switches by container width so mobile & Builder 390px preview stay stacked', () => {
  // Narrow mobile viewport (390px) & inner card widths (~320-358px) -> stacked lettered A/B/C
  assert.equal(getPairMatchLayoutMode(320), 'stacked');
  assert.equal(getPairMatchLayoutMode(358), 'stacked');
  assert.equal(getPairMatchLayoutMode(390), 'stacked');
  assert.equal(getPairMatchLayoutMode(PAIR_MATCH_COLUMNS_MIN_WIDTH - 1), 'stacked');

  // Wide containers (tablet/desktop cards) -> 2 columns with SVG connectors
  assert.equal(getPairMatchLayoutMode(PAIR_MATCH_COLUMNS_MIN_WIDTH), 'columns');
  assert.equal(getPairMatchLayoutMode(680), 'columns');
  assert.equal(getPairMatchLayoutMode(920), 'columns');

  // Unmeasured or invalid measurements safely default to stacked (never crushed columns)
  assert.equal(getPairMatchLayoutMode(null), 'stacked');
  assert.equal(getPairMatchLayoutMode(undefined), 'stacked');
  assert.equal(getPairMatchLayoutMode(0), 'stacked');
  assert.equal(getPairMatchLayoutMode(-10), 'stacked');
  assert.equal(getPairMatchLayoutMode(Number.NaN), 'stacked');
});

test('getSortListLayoutMode and shouldUseTwoColumnRow enforce container-width thresholds', () => {
  assert.equal(getSortListLayoutMode(320), 'stacked');
  assert.equal(getSortListLayoutMode(SORT_LIST_INLINE_MIN_WIDTH - 1), 'stacked');
  assert.equal(getSortListLayoutMode(SORT_LIST_INLINE_MIN_WIDTH), 'inline');
  assert.equal(getSortListLayoutMode(720), 'inline');
  assert.equal(getSortListLayoutMode(null), 'stacked');

  assert.equal(shouldUseTwoColumnRow(920, false), false);
  assert.equal(shouldUseTwoColumnRow(390, true), false);
  assert.equal(shouldUseTwoColumnRow(TWO_COL_ROW_MIN_WIDTH - 1, true), false);
  assert.equal(shouldUseTwoColumnRow(TWO_COL_ROW_MIN_WIDTH, true), true);
  assert.equal(shouldUseTwoColumnRow(860, true), true);
  assert.equal(shouldUseTwoColumnRow(undefined, true), false);
});

test('ActivityElementRenderer uses container-width sensing instead of viewport md: queries for Pairing and Sorting', () => {
  const renderer = read('src/components/ActivityElementRenderer.tsx');
  assert.match(renderer, /getPairMatchLayoutMode/, 'PairMatchInteractive must use getPairMatchLayoutMode');
  assert.match(renderer, /data-pair-layout=/, 'PairMatchInteractive must expose data-pair-layout');
  assert.doesNotMatch(
    renderer,
    /\bhidden md:grid\b|\bmd:hidden\b/,
    'ActivityElementRenderer must not switch Pairing via viewport md: breakpoints'
  );
  assert.match(renderer, /@container/, 'ActivityElementRenderer must declare @container');
  assert.match(renderer, /@\[420px\]:flex-row/, 'Sorting must switch row layout via container query');

  const visualBlocks = read('src/components/VisualBlocksRenderer.tsx');
  assert.match(visualBlocks, /@container/, 'VisualBlocksRenderer must declare @container');
  assert.match(
    visualBlocks,
    /@\[600px\]:grid-cols-2/,
    'VisualBlocksRenderer must collapse half-width rows via container query'
  );
  assert.doesNotMatch(
    visualBlocks,
    /\bmd:grid-cols-2\b/,
    'VisualBlocksRenderer must not rely on viewport md:grid-cols-2'
  );

  // Verify all 15 ActivityElementType renderers exist in ActivityElementRenderer
  const all15Types = [
    'text',
    'passage',
    'image',
    'video',
    'audio',
    'link_file',
    'explainer',
    'mcq',
    'short_answer',
    'gap_fill',
    'sort_list',
    'pair_match',
    'writing',
    'reflection',
    'read_confirm',
  ];
  for (const type of all15Types) {
    assert.match(
      renderer,
      new RegExp(`['"]${type}['"]`),
      `ActivityElementRenderer must handle element type "${type}"`
    );
  }
});
