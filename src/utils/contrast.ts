export interface RGBColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface ThemeTokenPalette {
  '--bg-canvas': string;
  '--bg-surface': string;
  '--bg-surface-2': string;
  '--bg-surface-3': string;
  '--border-subtle': string;
  '--border-strong': string;
  '--text-ink': string;
  '--text-ink-2': string;
  '--text-ink-3': string;
  '--brand-900': string;
  '--brand-700': string;
  '--brand-600': string;
  '--brand-action': string;
  '--brand-action-hover': string;
  '--brand-500': string;
  '--brand-text': string;
  '--brand-tint': string;
  '--brand-tint-soft': string;
  '--on-brand': string;
  '--semantic-success': string;
  '--semantic-success-tint': string;
  '--semantic-success-solid': string;
  '--semantic-success-solid-hover': string;
  '--on-success-solid': string;
  '--semantic-warning': string;
  '--semantic-warning-tint': string;
  '--semantic-warning-solid': string;
  '--semantic-warning-solid-hover': string;
  '--on-warning-solid': string;
  '--semantic-danger': string;
  '--semantic-danger-tint': string;
  '--semantic-danger-solid': string;
  '--semantic-danger-solid-hover': string;
  '--on-danger-solid': string;
  '--semantic-info': string;
  '--semantic-info-tint': string;
  '--semantic-accent': string;
  '--semantic-accent-tint': string;
  '--control-dark': string;
  '--control-dark-hover': string;
  '--on-control-dark': string;
}

export type ThemeTokenName = keyof ThemeTokenPalette;

export const THEME_TOKENS: Record<'light' | 'dark', ThemeTokenPalette> = {
  light: {
    '--bg-canvas': '#f5f6f8',
    '--bg-surface': '#ffffff',
    '--bg-surface-2': '#f0f2f5',
    '--bg-surface-3': '#e9ecf1',
    '--border-subtle': '#e3e6eb',
    '--border-strong': '#cfd5de',
    '--text-ink': '#14181f',
    '--text-ink-2': '#4b5565',
    '--text-ink-3': '#626c7a',
    '--brand-900': '#7f1d16',
    '--brand-700': '#9b2118',
    '--brand-600': '#b3261e',
    '--brand-action': '#b3261e',
    '--brand-action-hover': '#9b2118',
    '--brand-500': '#c9342b',
    '--brand-text': '#b3261e',
    '--brand-tint': '#fbe9e7',
    '--brand-tint-soft': '#fff5f4',
    '--on-brand': '#ffffff',
    '--semantic-success': '#067647',
    '--semantic-success-tint': '#ecfdf3',
    '--semantic-success-solid': '#047857',
    '--semantic-success-solid-hover': '#065f46',
    '--on-success-solid': '#ffffff',
    '--semantic-warning': '#b54708',
    '--semantic-warning-tint': '#fff6e5',
    '--semantic-warning-solid': '#b45309',
    '--semantic-warning-solid-hover': '#92400e',
    '--on-warning-solid': '#ffffff',
    '--semantic-danger': '#b42318',
    '--semantic-danger-tint': '#fef2f2',
    '--semantic-danger-solid': '#be123c',
    '--semantic-danger-solid-hover': '#9f1239',
    '--on-danger-solid': '#ffffff',
    '--semantic-info': '#175cd3',
    '--semantic-info-tint': '#eff6ff',
    '--semantic-accent': '#6d28d9',
    '--semantic-accent-tint': '#f5f3ff',
    '--control-dark': '#14181f',
    '--control-dark-hover': '#20252e',
    '--on-control-dark': '#ffffff',
  },
  dark: {
    '--bg-canvas': '#0f1216',
    '--bg-surface': '#171b22',
    '--bg-surface-2': '#20252e',
    '--bg-surface-3': '#272e38',
    '--border-subtle': '#2a313b',
    '--border-strong': '#3a4351',
    '--text-ink': '#eef2f7',
    '--text-ink-2': '#c3ccd8',
    '--text-ink-3': '#98a4b3',
    '--brand-900': '#7f1d16',
    '--brand-700': '#a53830',
    '--brand-600': '#c9342b',
    '--brand-action': '#c9342b',
    '--brand-action-hover': '#ba3a32',
    '--brand-500': '#f07168',
    '--brand-text': '#f07168',
    '--brand-tint': 'rgba(240, 113, 104, 0.16)',
    '--brand-tint-soft': 'rgba(240, 113, 104, 0.08)',
    '--on-brand': '#ffffff',
    '--semantic-success': '#3dd68c',
    '--semantic-success-tint': 'rgba(61, 214, 140, 0.14)',
    '--semantic-success-solid': '#047857',
    '--semantic-success-solid-hover': '#067647',
    '--on-success-solid': '#ffffff',
    '--semantic-warning': '#f5a524',
    '--semantic-warning-tint': 'rgba(245, 165, 36, 0.14)',
    '--semantic-warning-solid': '#b45309',
    '--semantic-warning-solid-hover': '#92400e',
    '--on-warning-solid': '#ffffff',
    '--semantic-danger': '#fda29b',
    '--semantic-danger-tint': 'rgba(253, 162, 155, 0.14)',
    '--semantic-danger-solid': '#be123c',
    '--semantic-danger-solid-hover': '#e11d48',
    '--on-danger-solid': '#ffffff',
    '--semantic-info': '#84adff',
    '--semantic-info-tint': 'rgba(132, 173, 255, 0.14)',
    '--semantic-accent': '#c4b5fd',
    '--semantic-accent-tint': 'rgba(167, 139, 250, 0.16)',
    '--control-dark': '#272e38',
    '--control-dark-hover': '#323b48',
    '--on-control-dark': '#ffffff',
  },
};

export interface ContrastPairSpec {
  id: string;
  label: string;
  fg: ThemeTokenName;
  bg: ThemeTokenName;
  backdrop?: ThemeTokenName;
  minRatio: 4.5 | 3.0;
  kind: 'body' | 'ui';
}

export const DOCUMENTED_CONTRAST_PAIRS: ContrastPairSpec[] = [
  { id: 'ink-canvas', label: 'Primary ink on canvas', fg: '--text-ink', bg: '--bg-canvas', minRatio: 4.5, kind: 'body' },
  { id: 'ink-surface', label: 'Primary ink on surface', fg: '--text-ink', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'ink-surface2', label: 'Primary ink on surface-2', fg: '--text-ink', bg: '--bg-surface-2', minRatio: 4.5, kind: 'body' },
  { id: 'ink-surface3', label: 'Primary ink on surface-3', fg: '--text-ink', bg: '--bg-surface-3', minRatio: 4.5, kind: 'body' },
  { id: 'ink2-canvas', label: 'Secondary ink on canvas', fg: '--text-ink-2', bg: '--bg-canvas', minRatio: 4.5, kind: 'body' },
  { id: 'ink2-surface', label: 'Secondary ink on surface', fg: '--text-ink-2', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'ink2-surface2', label: 'Secondary ink on surface-2', fg: '--text-ink-2', bg: '--bg-surface-2', minRatio: 4.5, kind: 'body' },
  { id: 'ink3-canvas', label: 'Muted ink on canvas', fg: '--text-ink-3', bg: '--bg-canvas', minRatio: 4.5, kind: 'body' },
  { id: 'ink3-surface', label: 'Muted ink on surface', fg: '--text-ink-3', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'ink3-surface2', label: 'Muted ink on surface-2', fg: '--text-ink-3', bg: '--bg-surface-2', minRatio: 4.5, kind: 'body' },
  { id: 'onbrand-action', label: 'On-brand text on brand action', fg: '--on-brand', bg: '--brand-action', minRatio: 4.5, kind: 'body' },
  { id: 'onbrand-hover', label: 'On-brand text on brand hover', fg: '--on-brand', bg: '--brand-action-hover', minRatio: 4.5, kind: 'body' },
  { id: 'onbrand-700', label: 'On-brand text on brand-700', fg: '--on-brand', bg: '--brand-700', minRatio: 4.5, kind: 'body' },
  { id: 'onbrand-900', label: 'On-brand text on brand-900', fg: '--on-brand', bg: '--brand-900', minRatio: 4.5, kind: 'body' },
  { id: 'brandtext-surface', label: 'Brand text on surface', fg: '--brand-text', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'brandtext-canvas', label: 'Brand text on canvas', fg: '--brand-text', bg: '--bg-canvas', minRatio: 4.5, kind: 'body' },
  { id: 'brandtext-tint', label: 'Brand text on brand-tint', fg: '--brand-text', bg: '--brand-tint', backdrop: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'brandtext-tint-soft', label: 'Brand text on brand-tint-soft', fg: '--brand-text', bg: '--brand-tint-soft', backdrop: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'success-surface', label: 'Success text on surface', fg: '--semantic-success', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'success-tint', label: 'Success text on success-tint', fg: '--semantic-success', bg: '--semantic-success-tint', backdrop: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'onsuccess-solid', label: 'White text on success-solid button', fg: '--on-success-solid', bg: '--semantic-success-solid', minRatio: 4.5, kind: 'body' },
  { id: 'onsuccess-solid-hover', label: 'White text on success-solid hover', fg: '--on-success-solid', bg: '--semantic-success-solid-hover', minRatio: 4.5, kind: 'body' },
  { id: 'warning-surface', label: 'Warning text on surface', fg: '--semantic-warning', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'warning-tint', label: 'Warning text on warning-tint', fg: '--semantic-warning', bg: '--semantic-warning-tint', backdrop: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'onwarning-solid', label: 'White text on warning-solid button', fg: '--on-warning-solid', bg: '--semantic-warning-solid', minRatio: 4.5, kind: 'body' },
  { id: 'danger-surface', label: 'Danger text on surface', fg: '--semantic-danger', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'danger-tint', label: 'Danger text on danger-tint', fg: '--semantic-danger', bg: '--semantic-danger-tint', backdrop: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'ondanger-solid', label: 'White text on danger-solid button', fg: '--on-danger-solid', bg: '--semantic-danger-solid', minRatio: 4.5, kind: 'body' },
  { id: 'info-surface', label: 'Info text on surface', fg: '--semantic-info', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'info-tint', label: 'Info text on info-tint', fg: '--semantic-info', bg: '--semantic-info-tint', backdrop: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'accent-surface', label: 'Accent text on surface', fg: '--semantic-accent', bg: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'accent-tint', label: 'Accent text on accent-tint', fg: '--semantic-accent', bg: '--semantic-accent-tint', backdrop: '--bg-surface', minRatio: 4.5, kind: 'body' },
  { id: 'controldark', label: 'White text on dark control pill', fg: '--on-control-dark', bg: '--control-dark', minRatio: 4.5, kind: 'body' },
  { id: 'controldark-hover', label: 'White text on dark control hover', fg: '--on-control-dark', bg: '--control-dark-hover', minRatio: 4.5, kind: 'body' },
  { id: 'brandaction-surface-ui', label: 'Brand action UI/icon on surface', fg: '--brand-action', bg: '--bg-surface', minRatio: 3.0, kind: 'ui' },
];

export function parseCssColor(input: string): RGBColor {
  const value = input.trim();
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1,
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
  }
  const rgbaMatch = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgbaMatch) {
    return {
      r: Number(rgbaMatch[1]),
      g: Number(rgbaMatch[2]),
      b: Number(rgbaMatch[3]),
      a: rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1,
    };
  }
  throw new Error(`Unsupported color format: ${input}`);
}

export function compositeOver(fg: RGBColor, bg: RGBColor): RGBColor {
  const alpha = fg.a;
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  };
}

function linearizeChannel(channel: number): number {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(color: RGBColor): number {
  const r = linearizeChannel(color.r);
  const g = linearizeChannel(color.g);
  const b = linearizeChannel(color.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fgInput: string, bgInput: string, backdropInput?: string): number {
  const rawBg = parseCssColor(bgInput);
  const resolvedBg =
    rawBg.a < 1 && backdropInput ? compositeOver(rawBg, parseCssColor(backdropInput)) : rawBg;
  const rawFg = parseCssColor(fgInput);
  const resolvedFg = rawFg.a < 1 ? compositeOver(rawFg, resolvedBg) : rawFg;
  const l1 = relativeLuminance(resolvedFg);
  const l2 = relativeLuminance(resolvedBg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ContrastResult {
  pair: ContrastPairSpec;
  theme: 'light' | 'dark';
  ratio: number;
  pass: boolean;
  fgHex: string;
  bgValue: string;
}

export function evaluateThemeContrast(theme: 'light' | 'dark'): ContrastResult[] {
  const palette = THEME_TOKENS[theme];
  return DOCUMENTED_CONTRAST_PAIRS.map((pair) => {
    const fgHex = palette[pair.fg];
    const bgValue = palette[pair.bg];
    const backdropValue = pair.backdrop ? palette[pair.backdrop] : undefined;
    const ratio = contrastRatio(fgHex, bgValue, backdropValue);
    return {
      pair,
      theme,
      ratio,
      pass: ratio >= pair.minRatio,
      fgHex,
      bgValue,
    };
  });
}
