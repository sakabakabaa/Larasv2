import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BAND_HEADER_ROW_HEIGHT,
  buildBandHeaderTitles,
  canShowBandSharedPrefix,
  COL_HEADER_HEIGHT_COLLAPSED,
  COL_HEADER_HEIGHT_SINGLE,
  COL_HEADER_HEIGHT_WRAPPED,
  computeColumnHeaderRowHeight,
  computeStickyHeaderHeight,
  estimateWrappedTitleLines,
  findCommonWordPrefix,
  formatColumnDueDate,
} from '../penilaianColumnHeaders';

describe('findCommonWordPrefix', () => {
  it('strips shared leading words and keeps distinctive remainders', () => {
    const res = findCommonWordPrefix([
      'Textproduktion 1: Vorstellung',
      'Textproduktion 2: Familie',
      'Textproduktion 3: Tagesablauf',
    ]);
    assert.equal(res.prefix, 'Textproduktion');
    assert.deepEqual(res.remainders, ['1: Vorstellung', '2: Familie', '3: Tagesablauf']);
  });

  it('respects whole-word boundaries for numbers like "Textproduktion 1" and "Textproduktion 10"', () => {
    const res = findCommonWordPrefix(['Textproduktion 1', 'Textproduktion 10']);
    assert.equal(res.prefix, 'Textproduktion');
    assert.deepEqual(res.remainders, ['1', '10']);
  });

  it('cleans trailing separator punctuation from shared prefix and leading separators from remainders', () => {
    const colon = findCommonWordPrefix([
      'Textproduktion: Vorstellung',
      'Textproduktion: Familie',
    ]);
    assert.equal(colon.prefix, 'Textproduktion');
    assert.deepEqual(colon.remainders, ['Vorstellung', 'Familie']);

    const dash = findCommonWordPrefix([
      'Tugas Menulis - Pengenalan',
      'Tugas Menulis - Penutup',
    ]);
    assert.equal(dash.prefix, 'Tugas Menulis');
    assert.deepEqual(dash.remainders, ['Pengenalan', 'Penutup']);
  });

  it('returns null prefix when titles have no shared leading word', () => {
    const res = findCommonWordPrefix(['Essay 1', 'Midterm', 'Final']);
    assert.equal(res.prefix, null);
    assert.deepEqual(res.remainders, ['Essay 1', 'Midterm', 'Final']);
  });

  it('returns null prefix for a single column or empty list', () => {
    const single = findCommonWordPrefix(['Textproduktion 1: Vorstellung']);
    assert.equal(single.prefix, null);
    assert.deepEqual(single.remainders, ['Textproduktion 1: Vorstellung']);

    const empty = findCommonWordPrefix([]);
    assert.equal(empty.prefix, null);
    assert.deepEqual(empty.remainders, []);
  });

  it('returns null prefix for identical titles because no distinctive remainder exists', () => {
    const res = findCommonWordPrefix([
      'Textproduktion 1: Vorstellung',
      'Textproduktion 1: Vorstellung',
    ]);
    assert.equal(res.prefix, null);
    assert.deepEqual(res.remainders, [
      'Textproduktion 1: Vorstellung',
      'Textproduktion 1: Vorstellung',
    ]);
  });

  it('backs off token-by-token when one title is a strict prefix of another', () => {
    const backedOff = findCommonWordPrefix([
      'Textproduktion A',
      'Textproduktion A 1',
      'Textproduktion A 2',
    ]);
    assert.equal(backedOff.prefix, 'Textproduktion');
    assert.deepEqual(backedOff.remainders, ['A', 'A 1', 'A 2']);

    const cannotBackOff = findCommonWordPrefix(['Textproduktion', 'Textproduktion 2']);
    assert.equal(cannotBackOff.prefix, null);
    assert.deepEqual(cannotBackOff.remainders, ['Textproduktion', 'Textproduktion 2']);
  });

  it('matches prefixes case-insensitively while preserving the first title casing', () => {
    const res = findCommonWordPrefix(['Textproduktion 1: A', 'textproduktion 2: B']);
    assert.equal(res.prefix, 'Textproduktion');
    assert.deepEqual(res.remainders, ['1: A', '2: B']);
  });

  it('never produces an empty prefix or punctuation-only remainders', () => {
    const punctOnlyPrefix = findCommonWordPrefix(['- Alpha', '- Beta']);
    assert.equal(punctOnlyPrefix.prefix, null);

    const punctOnlyRemainders = findCommonWordPrefix(['Quiz -', 'Quiz :']);
    assert.equal(punctOnlyRemainders.prefix, null);
  });
});

describe('buildBandHeaderTitles', () => {
  it('assigns 1-based group numbers and structured display titles', () => {
    const items = buildBandHeaderTitles([
      'Textproduktion 1: Vorstellung',
      'Textproduktion 2: Familie',
    ]);
    assert.deepEqual(items, [
      {
        fullTitle: 'Textproduktion 1: Vorstellung',
        sharedPrefix: 'Textproduktion',
        displayTitle: '1: Vorstellung',
        orderInGroup: 1,
      },
      {
        fullTitle: 'Textproduktion 2: Familie',
        sharedPrefix: 'Textproduktion',
        displayTitle: '2: Familie',
        orderInGroup: 2,
      },
    ]);
  });

  it('keeps full title as displayTitle when no shared prefix applies', () => {
    const items = buildBandHeaderTitles(['UTS']);
    assert.deepEqual(items, [
      {
        fullTitle: 'UTS',
        sharedPrefix: null,
        displayTitle: 'UTS',
        orderInGroup: 1,
      },
    ]);
  });
});

describe('column header height, band prefix fit & due date helpers', () => {
  it('returns compact single-line height in collapsed mode regardless of title length', () => {
    const longCols = [
      { displayTitle: 'UTS', widthPx: 168 },
      { displayTitle: '1: Vorstellung und Familienbeschreibung', widthPx: 120 },
    ];

    // Default mode is collapsed
    assert.equal(computeColumnHeaderRowHeight(longCols), COL_HEADER_HEIGHT_COLLAPSED);
    assert.equal(computeColumnHeaderRowHeight(longCols, 'collapsed'), COL_HEADER_HEIGHT_COLLAPSED);
    assert.equal(computeColumnHeaderRowHeight([], 'collapsed'), COL_HEADER_HEIGHT_COLLAPSED);

    assert.equal(
      computeStickyHeaderHeight(true, COL_HEADER_HEIGHT_COLLAPSED),
      BAND_HEADER_ROW_HEIGHT + COL_HEADER_HEIGHT_COLLAPSED + 1
    );
    assert.equal(
      computeStickyHeaderHeight(false, COL_HEADER_HEIGHT_COLLAPSED),
      COL_HEADER_HEIGHT_COLLAPSED + 1
    );
  });

  it('computes a single uniform header height in expanded mode that grows when any column wraps', () => {
    assert.equal(estimateWrappedTitleLines('UTS', 168), 1);
    assert.equal(
      estimateWrappedTitleLines('1: Vorstellung und Familienbeschreibung', 168),
      2
    );

    const singleHeight = computeColumnHeaderRowHeight(
      [
        { displayTitle: 'UTS', widthPx: 168 },
        { displayTitle: 'UAS', widthPx: 168 },
      ],
      'expanded'
    );
    assert.equal(singleHeight, COL_HEADER_HEIGHT_SINGLE);

    const wrappedHeight = computeColumnHeaderRowHeight(
      [
        { displayTitle: 'UTS', widthPx: 168 },
        { displayTitle: '1: Vorstellung und Familienbeschreibung', widthPx: 168 },
      ],
      'expanded'
    );
    assert.equal(wrappedHeight, COL_HEADER_HEIGHT_WRAPPED);
    assert.ok(COL_HEADER_HEIGHT_COLLAPSED < COL_HEADER_HEIGHT_SINGLE);
    assert.ok(COL_HEADER_HEIGHT_SINGLE < COL_HEADER_HEIGHT_WRAPPED);

    assert.equal(
      computeStickyHeaderHeight(true, wrappedHeight),
      BAND_HEADER_ROW_HEIGHT + COL_HEADER_HEIGHT_WRAPPED + 1
    );
    assert.equal(
      computeStickyHeaderHeight(false, singleHeight),
      COL_HEADER_HEIGHT_SINGLE + 1
    );
  });

  it('shows band shared prefix inline only when the band header has enough horizontal room', () => {
    assert.equal(
      canShowBandSharedPrefix({
        bandWidthPx: 6 * 168,
        groupTitle: 'Tugas',
        count: 6,
        badgeText: '20%',
        sharedPrefix: 'Textproduktion',
        isCollapsible: true,
      }),
      true
    );

    // Collapsed summary column (112px) does not have room
    assert.equal(
      canShowBandSharedPrefix({
        bandWidthPx: 112,
        groupTitle: 'Tugas',
        count: 6,
        badgeText: '20%',
        sharedPrefix: 'Textproduktion',
        isCollapsible: true,
      }),
      false
    );

    // Null or blank prefix never renders
    assert.equal(
      canShowBandSharedPrefix({
        bandWidthPx: 600,
        groupTitle: 'Tugas',
        count: 6,
        badgeText: '20%',
        sharedPrefix: null,
        isCollapsible: true,
      }),
      false
    );
  });

  it('formats ISO due dates cleanly per locale and ignores empty values', () => {
    assert.equal(formatColumnDueDate(null, 'en'), null);
    assert.equal(formatColumnDueDate('   ', 'id'), null);
    assert.equal(formatColumnDueDate('2026-12-01', 'en'), 'Dec 1, 2026');
    assert.equal(formatColumnDueDate('2026-12-01T23:59:00Z', 'en'), 'Dec 1, 2026');
    const idFormatted = formatColumnDueDate('2026-12-01', 'id');
    assert.ok(idFormatted && idFormatted.includes('01') && idFormatted.includes('2026'));
  });
});
