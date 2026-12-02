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
  const dotRadius = options.dotRadius ?? 3.1;
  const charGapCols = options.charGapCols ?? 1.4;
  const spaceCols = options.spaceCols ?? 3;
  const maxChars = options.maxChars ?? 12;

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
          dots.push({
            cx: Number(((cursorCol + col) * dotStep + dotRadius).toFixed(2)),
            cy: Number((row * dotStep + dotRadius).toFixed(2)),
          });
        }
      }
    }

    cursorCol += glyphCols;
    if (i < text.length - 1 && text[i + 1] !== ' ') {
      cursorCol += charGapCols;
    }
  }

  const totalCols = Math.max(cursorCol, 1);
  const width = Number(((totalCols - 1) * dotStep + dotRadius * 2).toFixed(2));
  const height = Number(((GLYPH_HEIGHT - 1) * dotStep + dotRadius * 2).toFixed(2));

  return {
    text,
    width,
    height,
    dotRadius,
    dots,
  };
}
