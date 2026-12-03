/**
 * Pure helpers for Penilaian spreadsheet column headers:
 * - Whole-word common prefix stripping per band/group (so "Textproduktion 1: Vorstellung"
 *   and "Textproduktion 2: Familie" show muted "Textproduktion" + bold "1: Vorstellung")
 * - Consistent single computed header height across all panes (prevents horizontal
 *   virtualization jitter and keeps sticky left/middle/right rows aligned)
 * - Locale-aware due date formatting for tooltips and Jump-to-column lists
 */
import { formatDisplayDate } from './controls/dateFormat';

export type ColumnHeaderMode = 'collapsed' | 'expanded';

export const BAND_HEADER_ROW_HEIGHT = 28;
export const COL_HEADER_HEIGHT_COLLAPSED = 56;
export const COL_HEADER_HEIGHT_SINGLE = 76;
export const COL_HEADER_HEIGHT_WRAPPED = 92;

const TRAILING_SEP_RE = /[\s:\-–—/|·•]+$/;
const LEADING_SEP_RE = /^[\s:\-–—/|·•]+/;
const HEADER_HORIZONTAL_PADDING_PX = 20;
const HEADER_AVG_CHAR_PX = 7.2;
const BAND_PREFIX_MIN_REMAINING_PX = 56;
const BAND_AVG_CHAR_PX = 6.5;

export interface CommonWordPrefixResult {
  /** Shared leading whole-word prefix across all titles, or null if none applies. */
  prefix: string | null;
  /** Distinctive remainders aligned 1:1 with input titles, or trimmed full titles when prefix is null. */
  remainders: string[];
}

export interface GroupColumnTitleDisplay {
  /** Full original trimmed title. */
  fullTitle: string;
  /** Shared band-level prefix stripped from this title, or null if none. */
  sharedPrefix: string | null;
  /** Distinctive remainder when sharedPrefix is present, otherwise fullTitle. */
  displayTitle: string;
  /** 1-based order number within the band/group (#1..#N). */
  orderInGroup: number;
}

function cleanPrefixCandidate(tokens: readonly string[]): string {
  return tokens.join(' ').replace(TRAILING_SEP_RE, '').trim();
}

function cleanRemainderCandidate(tokens: readonly string[]): string {
  return tokens.join(' ').replace(LEADING_SEP_RE, '').trim();
}

/**
 * Computes the longest shared leading whole-word prefix across `titles`.
 *
 * Rules:
 * - Only strips a prefix when `titles.length >= 2`.
 * - Matches strictly on whitespace-delimited whole-word tokens (case-insensitive),
 *   so `"Textproduktion 1"` and `"Textproduktion 10"` share `"Textproduktion"`
 *   with remainders `"1"` and `"10"` (never `"Textproduktion 1"` / `"0"`).
 * - Only applies when every title retains a non-empty remainder AND at least 2
 *   distinct remainders exist (so identical titles keep their full title with
 *   `prefix: null`).
 * - Backs off token-by-token if a longer shared prefix would leave any title empty.
 */
export function findCommonWordPrefix(titles: readonly string[]): CommonWordPrefixResult {
  const trimmed = titles.map((t) => t.trim());
  if (trimmed.length < 2) {
    return { prefix: null, remainders: trimmed };
  }

  const tokenized = trimmed.map((t) => (t.length > 0 ? t.split(/\s+/) : []));
  if (tokenized.some((tokens) => tokens.length === 0)) {
    return { prefix: null, remainders: trimmed };
  }

  const minLen = Math.min(...tokenized.map((tokens) => tokens.length));
  let sharedCount = 0;
  for (let i = 0; i < minLen; i += 1) {
    const refToken = tokenized[0][i].toLowerCase();
    const allMatch = tokenized.every((tokens) => tokens[i].toLowerCase() === refToken);
    if (!allMatch) break;
    sharedCount += 1;
  }

  // Back off one token at a time until we find a clean non-empty prefix with
  // non-empty, distinctive remainders across all titles.
  for (let k = sharedCount; k >= 1; k -= 1) {
    const prefix = cleanPrefixCandidate(tokenized[0].slice(0, k));
    if (!prefix) continue;

    const remainders = tokenized.map((tokens) => cleanRemainderCandidate(tokens.slice(k)));
    if (remainders.some((r) => r.length === 0)) continue;

    const distinctRemainders = new Set(remainders.map((r) => r.toLowerCase()));
    if (distinctRemainders.size < 2) continue;

    return { prefix, remainders };
  }

  return { prefix: null, remainders: trimmed };
}

/**
 * Builds structured header display metadata for all columns within one band/group.
 */
export function buildBandHeaderTitles(titles: readonly string[]): GroupColumnTitleDisplay[] {
  const { prefix, remainders } = findCommonWordPrefix(titles);
  return titles.map((raw, idx) => {
    const fullTitle = raw.trim();
    const displayTitle = prefix ? remainders[idx] || fullTitle : fullTitle;
    return {
      fullTitle,
      sharedPrefix: prefix,
      displayTitle,
      orderInGroup: idx + 1,
    };
  });
}

/**
 * Estimates whether a column header title wraps onto 2 lines at the given width.
 */
export function estimateWrappedTitleLines(text: string, columnWidthPx: number): 1 | 2 {
  const trimmed = text.trim();
  if (!trimmed) return 1;
  const availablePx = Math.max(36, columnWidthPx - HEADER_HORIZONTAL_PADDING_PX);
  const estimatedWidthPx = trimmed.length * HEADER_AVG_CHAR_PX;
  return estimatedWidthPx > availablePx ? 2 : 1;
}

export interface BandSharedPrefixFitParams {
  bandWidthPx: number;
  groupTitle: string;
  count: number;
  badgeText: string | null;
  sharedPrefix: string | null;
  isCollapsible: boolean;
}

/**
 * Determines whether a band header has enough horizontal space to show the
 * band's shared column prefix inline (e.g. "Tugas (6) · Textproduktion")
 * without squeezing the group title or weight badge.
 */
export function canShowBandSharedPrefix(params: BandSharedPrefixFitParams): boolean {
  if (!params.sharedPrefix || !params.sharedPrefix.trim()) return false;
  const paddingAndGaps = 26;
  const chevronPx = params.isCollapsible ? 18 : 0;
  const dotPx = 14;
  const titlePx = params.groupTitle.trim().length * BAND_AVG_CHAR_PX;
  const countPx = params.isCollapsible ? (String(params.count).length + 2) * 6.2 + 6 : 0;
  const badgePx = params.badgeText ? params.badgeText.length * BAND_AVG_CHAR_PX + 8 : 0;
  const remainingPx =
    params.bandWidthPx - (paddingAndGaps + chevronPx + dotPx + titlePx + countPx + badgePx);
  return remainingPx >= BAND_PREFIX_MIN_REMAINING_PX;
}

/**
 * Computes one uniform header row height across all visible columns (not just the
 * currently virtualized slice) so left, middle, and right panes stay pixel-aligned
 * and scrolling horizontally never shifts row positions.
 *
 * - `'collapsed'` (default): single-line compact header (`COL_HEADER_HEIGHT_COLLAPSED`).
 * - `'expanded'`: two-line layout with muted prefix + 1- or 2-line bold remainder.
 */
export function computeColumnHeaderRowHeight(
  columns: readonly { displayTitle: string; widthPx: number }[],
  mode: ColumnHeaderMode = 'collapsed'
): number {
  if (mode === 'collapsed') {
    return COL_HEADER_HEIGHT_COLLAPSED;
  }
  for (const col of columns) {
    if (estimateWrappedTitleLines(col.displayTitle, col.widthPx) > 1) {
      return COL_HEADER_HEIGHT_WRAPPED;
    }
  }
  return COL_HEADER_HEIGHT_SINGLE;
}

/**
 * Computes total sticky header block height (optional band row + column header row + border)
 * for virtualization viewport math and `ensureCellVisible` scroll calculations.
 */
export function computeStickyHeaderHeight(
  hasBands: boolean,
  columnHeaderRowHeight: number
): number {
  return (hasBands ? BAND_HEADER_ROW_HEIGHT : 0) + columnHeaderRowHeight + 1;
}

/**
 * Formats a gradebook column's due date for tooltips and the Jump-to-column list.
 */
export function formatColumnDueDate(
  dueDate: string | null | undefined,
  locale: string
): string | null {
  if (!dueDate) return null;
  const trimmed = dueDate.trim();
  if (!trimmed) return null;
  const isoCandidate = trimmed.slice(0, 10);
  const formatted = formatDisplayDate(isoCandidate, locale);
  return formatted || trimmed;
}
