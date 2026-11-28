/**
 * Pure container-width layout classifiers for activity elements and grids.
 *
 * Activity elements can render on narrow phone viewports (390px), inside Visual Builder's
 * simulated mobile/tablet preview frames (on a desktop viewport), or inside half-width
 * two-column grid cells. Switching layouts by container width rather than browser viewport
 * width guarantees identical, readable rendering in every context.
 */

/** Minimum container width (px) to display Pairing's two-column SVG connector view. */
export const PAIR_MATCH_COLUMNS_MIN_WIDTH = 520;

/** Minimum container width (px) to display Sorting's JA/NEIN controls inline beside the prompt. */
export const SORT_LIST_INLINE_MIN_WIDTH = 420;

/** Minimum container width (px) to display half-width elements side by side in two columns. */
export const TWO_COL_ROW_MIN_WIDTH = 600;

export type PairMatchLayoutMode = 'columns' | 'stacked';
export type SortListLayoutMode = 'inline' | 'stacked';

/**
 * Classifies Pairing (`pair_match`) into two-column SVG view or stacked lettered A/B/C choices.
 * Unmeasured or invalid widths safely default to `'stacked'` to prevent crushed columns.
 */
export function getPairMatchLayoutMode(
  containerWidth: number | null | undefined
): PairMatchLayoutMode {
  if (
    typeof containerWidth !== 'number' ||
    !Number.isFinite(containerWidth) ||
    containerWidth <= 0
  ) {
    return 'stacked';
  }
  return containerWidth >= PAIR_MATCH_COLUMNS_MIN_WIDTH ? 'columns' : 'stacked';
}

/**
 * Classifies Sorting (`sort_list`) into inline row vs stacked statement + buttons.
 */
export function getSortListLayoutMode(
  containerWidth: number | null | undefined
): SortListLayoutMode {
  if (
    typeof containerWidth !== 'number' ||
    !Number.isFinite(containerWidth) ||
    containerWidth <= 0
  ) {
    return 'stacked';
  }
  return containerWidth >= SORT_LIST_INLINE_MIN_WIDTH ? 'inline' : 'stacked';
}

/**
 * Determines whether a two-column half-width row has enough horizontal space to stay split.
 */
export function shouldUseTwoColumnRow(
  containerWidth: number | null | undefined,
  isTwoCol: boolean
): boolean {
  if (!isTwoCol) return false;
  if (
    typeof containerWidth !== 'number' ||
    !Number.isFinite(containerWidth) ||
    containerWidth <= 0
  ) {
    return false;
  }
  return containerWidth >= TWO_COL_ROW_MIN_WIDTH;
}
