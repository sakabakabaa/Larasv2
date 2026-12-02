/**
 * Pure 5x7 dot-matrix bitmap font engine for rendering course codes
 * (e.g. "PSYC 215", "DATA 101", "ECON 102") as crisp, theme-reactive vector dots.
 */

export interface DotPoint {
  cx: number;
  cy: number;
}

export interface DotMatrixLayout {
  text: string;
  width: number;
  height: number;
  dotRadius: number;
  dots: DotPoint[];
}

export interface DotMatrixOptions {
  dotRadius?: number;
  dotStep?: number;
  charGapCols?: number;
  spaceCols?: number;
  maxChars?: number;
  /** Dots per bitmap stroke cell (1 = classic 5x7, 2 = bold 10x14 2-wide strokes). Default: 2. */
  strokeScale?: 1 | 2;
}

export interface DotBlinkTiming {
  /** Total CSS animation cycle duration in seconds (long window so blinks feel rare). */
  durationSec: number;
  /** Negative CSS animation delay in seconds so dots start staggered and never sync. */
  delaySec: number;
}

const GLYPH_HEIGHT = 7;

/**
 * 5x7 dot-matrix glyph patterns (`#` = active dot, `.` = empty cell).
 * Tuned for high typographic legibility at large watermark scales.
 */
const GLYPHS_5X7: Readonly<Record<string, readonly string[]>> = {
  A: [
    '.###.',
    '#...#',
    '#...#',
    '#####',
    '#...#',
    '#...#',
    '#...#',
  ],
  B: [
    '####.',
    '#...#',
    '#...#',
    '####.',
    '#...#',
    '#...#',
    '####.',
  ],
  C: [
    '.###.',
    '#...#',
    '#....',
    '#....',
    '#....',
    '#...#',
    '.###.',
  ],
  D: [
    '####.',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '####.',
  ],
  E: [
    '#####',
    '#....',
    '#....',
    '####.',
    '#....',
    '#....',
    '#####',
  ],
  F: [
    '#####',
    '#....',
    '#....',
    '####.',
    '#....',
    '#....',
    '#....',
  ],
  G: [
    '.###.',
    '#...#',
    '#....',
    '#..##',
    '#...#',
    '#...#',
    '.###.',
  ],
  H: [
    '#...#',
    '#...#',
    '#...#',
    '#####',
    '#...#',
    '#...#',
    '#...#',
  ],
  I: [
    '.###.',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '.###.',
  ],
  J: [
    '..###',
    '...#.',
    '...#.',
    '...#.',
    '#..#.',
    '#..#.',
    '.##..',
  ],
  K: [
    '#...#',
    '#..#.',
    '#.#..',
    '##...',
    '#.#..',
    '#..#.',
    '#...#',
  ],
  L: [
    '#....',
    '#....',
    '#....',
    '#....',
    '#....',
    '#....',
    '#####',
  ],
  M: [
    '#...#',
    '##.##',
    '#.#.#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
  ],
  N: [
    '#...#',
    '##..#',
    '#.#.#',
    '#..##',
    '#...#',
    '#...#',
    '#...#',
  ],
  O: [
    '.###.',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '.###.',
  ],
  P: [
    '####.',
    '#...#',
    '#...#',
    '####.',
    '#....',
    '#....',
    '#....',
  ],
  Q: [
    '.###.',
    '#...#',
    '#...#',
    '#...#',
    '#.#.#',
    '#..#.',
    '.##.#',
  ],
  R: [
    '####.',
    '#...#',
    '#...#',
    '####.',
    '#.#..',
    '#..#.',
    '#...#',
  ],
  S: [
    '.####',
    '#....',
    '#....',
    '.###.',
    '....#',
    '....#',
    '####.',
  ],
  T: [
    '#####',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
  ],
  U: [
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '.###.',
  ],
  V: [
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '.#.#.',
    '..#..',
  ],
  W: [
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#.#.#',
    '##.##',
    '#...#',
  ],
  X: [
    '#...#',
    '#...#',
    '.#.#.',
    '..#..',
    '.#.#.',
    '#...#',
    '#...#',
  ],
  Y: [
    '#...#',
    '#...#',
    '.#.#.',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
  ],
  Z: [
    '#####',
    '....#',
    '...#.',
    '..#..',
    '.#...',
    '#....',
    '#####',
  ],
  '0': [
    '.###.',
    '#..##',
    '#.#.#',
    '#.#.#',
    '##..#',
    '#...#',
    '.###.',
  ],
  '1': [
    '..#..',
    '.##..',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '.###.',
  ],
  '2': [
    '.###.',
    '#...#',
    '....#',
    '..##.',
    '.#...',
    '#....',
    '#####',
  ],
  '3': [
    '####.',
    '....#',
    '....#',
    '.###.',
    '....#',
    '....#',
    '####.',
  ],
  '4': [
    '...#.',
    '..##.',
    '.#.#.',
    '#..#.',
    '#####',
    '...#.',
    '...#.',
  ],
  '5': [
    '#####',
    '#....',
    '####.',
    '....#',
    '....#',
    '#...#',
    '.###.',
  ],
  '6': [
    '.###.',
    '#....',
    '####.',
    '#...#',
    '#...#',
    '#...#',
    '.###.',
  ],
  '7': [
    '#####',
    '....#',
    '...#.',
    '..#..',
    '.#...',
    '.#...',
    '.#...',
  ],
  '8': [
    '.###.',
    '#...#',
    '#...#',
    '.###.',
    '#...#',
    '#...#',
    '.###.',
  ],
  '9': [
    '.###.',
    '#...#',
    '#...#',
    '.####',
    '....#',
    '...#.',
    '.##..',
  ],
  '-': [
    '.....',
    '.....',
    '.....',
    '.###.',
    '.....',
    '.....',
    '.....',
  ],
  '/': [
    '....#',
    '...#.',
    '...#.',
    '..#..',
    '.#...',
    '.#...',
    '#....',
  ],
  '.': [
    '.....',
    '.....',
    '.....',
    '.....',
    '.....',
    '..#..',
    '..#..',
  ],
  ':': [
    '.....',
    '..#..',
    '..#..',
    '.....',
    '..#..',
    '..#..',
    '.....',
  ],
  '+': [
    '.....',
    '..#..',
    '..#..',
    '#####',
    '..#..',
    '..#..',
    '.....',
  ],
  '&': [
    '.##..',
    '#..#.',
    '#.#..',
    '.#...',
    '#.#.#',
    '#..#.',
    '.##.#',
  ],
};

/**
 * Normalizes a course code for the dot-matrix watermark:
 * trims, collapses consecutive spaces, converts to uppercase, removes unsupported symbols,
 * and caps length cleanly so the graphic remains balanced inside card viewports.
 */
export function normalizeDotMatrixCode(code: string, maxChars = 12): string {
  const safeMax = Math.max(1, Math.floor(maxChars));
  const cleaned = code
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .split('')
    .filter((ch) => ch === ' ' || Object.prototype.hasOwnProperty.call(GLYPHS_5X7, ch))
    .join('')
    .trim();

  if (!cleaned) return 'CRS';
  if (cleaned.length <= safeMax) return cleaned;
  return cleaned.slice(0, safeMax).trimEnd();
}

/**
 * Computes exact SVG dot coordinates and bounding viewBox for a course code.
 */
export function buildDotMatrixLayout(
  rawCode: string,
  options: DotMatrixOptions = {}
): DotMatrixLayout {
  const dotStep = options.dotStep ?? 10;
  const baseDotRadius = options.dotRadius ?? 3.1;
  const charGapCols = options.charGapCols ?? 1.4;
  const spaceCols = options.spaceCols ?? 3;
  const maxChars = options.maxChars ?? 12;
  const strokeScale: 1 | 2 = options.strokeScale ?? 2;

  const subStep = strokeScale === 2 ? dotStep / 2 : dotStep;
  const dotRadius = Number(
    (strokeScale === 2 ? baseDotRadius * 0.54 : baseDotRadius).toFixed(2)
  );

  const text = normalizeDotMatrixCode(rawCode, maxChars);
  const dots: DotPoint[] = [];

  let cursorCol = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') {
      cursorCol += spaceCols;
      continue;
    }

    const glyph = GLYPHS_5X7[ch];
    if (!glyph) continue;

    const glyphCols = glyph[0]?.length ?? 5;
    for (let row = 0; row < GLYPH_HEIGHT; row++) {
      const line = glyph[row] ?? '';
      for (let col = 0; col < glyphCols; col++) {
        if (line[col] === '#') {
          for (let dy = 0; dy < strokeScale; dy++) {
            for (let dx = 0; dx < strokeScale; dx++) {
              const subCol = (cursorCol + col) * strokeScale + dx;
              const subRow = row * strokeScale + dy;
              dots.push({
                cx: Number((subCol * subStep + dotRadius).toFixed(2)),
                cy: Number((subRow * subStep + dotRadius).toFixed(2)),
              });
            }
          }
        }
      }
    }

    cursorCol += glyphCols;
    if (i < text.length - 1 && text[i + 1] !== ' ') {
      cursorCol += charGapCols;
    }
  }

  const totalSubCols = Math.max(cursorCol * strokeScale, 1);
  const totalSubRows = GLYPH_HEIGHT * strokeScale;
  const width = Number(((totalSubCols - 1) * subStep + dotRadius * 2).toFixed(2));
  const height = Number(((totalSubRows - 1) * subStep + dotRadius * 2).toFixed(2));

  return {
    text,
    width,
    height,
    dotRadius,
    dots,
  };
}

/**
 * Deterministic per-dot rare blink schedule for the LED dot-matrix graphic.
 * Only ~28% of dots blink, each with a long varied cycle (9.5s–23.5s) and
 * staggered negative delay so the board sparkles subtly instead of strobing.
 */
export function computeDotBlinkTiming(
  seed: string,
  dotIndex: number
): DotBlinkTiming | null {
  let h = 2166136261 ^ dotIndex;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  const unsigned = h >>> 0;

  if (unsigned % 100 >= 28) {
    return null;
  }

  const durationSec = Number((9.5 + ((unsigned >>> 8) % 29) * 0.5).toFixed(1));
  const maxTenths = Math.max(1, Math.floor(durationSec * 10));
  const delaySec = Number((-(((unsigned >>> 16) % maxTenths) / 10)).toFixed(1));

  return { durationSec, delaySec };
}
