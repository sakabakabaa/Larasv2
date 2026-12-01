export interface SelectOptionInput {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

export interface SelectOptionItem {
  kind: 'option';
  index: number;
  value: string;
  label: string;
  disabled: boolean;
  group?: string;
}

export interface SelectGroupHeader {
  kind: 'group';
  label: string;
}

export type SelectListEntry = SelectOptionItem | SelectGroupHeader;

/** Lowercase and strip combining diacritics for accent-insensitive matching. */
export function normalise(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Normalise a plain list of option records into flat selectable options plus
 * grouped display entries (with group headers inserted when group changes).
 */
export function parseOptionItems(inputs: readonly SelectOptionInput[]): {
  options: SelectOptionItem[];
  entries: SelectListEntry[];
} {
  const options: SelectOptionItem[] = [];
  const entries: SelectListEntry[] = [];
  let activeGroup: string | undefined = undefined;

  for (const raw of inputs) {
    const group = raw.group?.trim() || undefined;
    if (group !== activeGroup) {
      activeGroup = group;
      if (group) {
        entries.push({ kind: 'group', label: group });
      }
    }
    const item: SelectOptionItem = {
      kind: 'option',
      index: options.length,
      value: raw.value,
      label: raw.label,
      disabled: Boolean(raw.disabled),
      group,
    };
    options.push(item);
    entries.push(item);
  }

  return { options, entries };
}

export function firstEnabledIndex(items: readonly SelectOptionItem[]): number {
  for (let i = 0; i < items.length; i += 1) {
    if (!items[i].disabled) return i;
  }
  return -1;
}

export function lastEnabledIndex(items: readonly SelectOptionItem[]): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (!items[i].disabled) return i;
  }
  return -1;
}

export function nextEnabledIndex(
  items: readonly SelectOptionItem[],
  currentIndex: number
): number {
  const len = items.length;
  if (len === 0) return -1;
  const start = currentIndex < 0 || currentIndex >= len ? -1 : currentIndex;
  for (let offset = 1; offset <= len; offset += 1) {
    const idx = (start + offset) % len;
    if (!items[idx].disabled) return idx;
  }
  return -1;
}

export function previousEnabledIndex(
  items: readonly SelectOptionItem[],
  currentIndex: number
): number {
  const len = items.length;
  if (len === 0) return -1;
  const start = currentIndex < 0 || currentIndex >= len ? 0 : currentIndex;
  for (let offset = 1; offset <= len; offset += 1) {
    const idx = (start - offset + len) % len;
    if (!items[idx].disabled) return idx;
  }
  return -1;
}

/** Jump forward or backward by `step` enabled items without wrapping. */
export function jumpEnabledIndex(
  items: readonly SelectOptionItem[],
  currentIndex: number,
  delta: number
): number {
  const enabled: number[] = [];
  for (let i = 0; i < items.length; i += 1) {
    if (!items[i].disabled) enabled.push(i);
  }
  if (enabled.length === 0) return -1;
  let pos = enabled.indexOf(currentIndex);
  if (pos === -1) {
    pos = delta >= 0 ? 0 : enabled.length - 1;
  } else {
    pos = Math.max(0, Math.min(enabled.length - 1, pos + delta));
  }
  return enabled[pos];
}

/**
 * Type-ahead prefix search over enabled options.
 * - Case-insensitive and accent-insensitive.
 * - When `buffer` is a single repeated character (e.g. "aa" or "aaa"),
 *   cycles through enabled items starting with that character from `startIndex + 1`.
 */
export function matchTypeAhead(
  items: readonly SelectOptionItem[],
  buffer: string,
  startIndex: number
): number {
  const len = items.length;
  if (len === 0) return -1;
  const needle = normalise(buffer);
  if (!needle) return -1;

  const isRepeatedChar =
    needle.length > 1 && [...needle].every((ch) => ch === needle[0]);

  const search = (prefix: string, fromOffset: number): number => {
    for (let i = 0; i < len; i += 1) {
      const idx = (fromOffset + i + len) % len;
      const item = items[idx];
      if (item.disabled) continue;
      if (normalise(item.label).startsWith(prefix)) return idx;
    }
    return -1;
  };

  const baseStart = startIndex >= 0 && startIndex < len ? startIndex : -1;

  if (isRepeatedChar) {
    return search(needle[0], (baseStart + 1) % len);
  }

  // Try matching multi-char buffer starting from current index first so typing
  // "ber" while on "Berlin" keeps "Berlin" selected.
  const startFrom = needle.length === 1 ? (baseStart + 1) % len : Math.max(0, baseStart);
  return search(needle, startFrom);
}
