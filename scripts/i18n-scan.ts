import fs from 'node:fs';
import path from 'node:path';

export type FindingKind =
  | 'jsx-text'
  | 'prop-literal'
  | 'toast-or-error'
  | 'ternary-string'
  | 'ui-property';

export interface ScanFinding {
  line: number;
  kind: FindingKind;
  text: string;
  snippet: string;
}

export interface FileScanResult {
  file: string;
  count: number;
  findings: ScanFinding[];
}

const ROOT_DIR = process.cwd();

const USER_FACING_PROPS = new Set([
  'placeholder',
  'title',
  'aria-label',
  'alt',
  'label',
  'description',
  'confirmLabel',
  'cancelLabel',
  'actionLabel',
  'retryLabel',
  'contextLabel',
  'draftNote',
]);

const UI_OBJECT_PROPS = new Set([
  'label',
  'title',
  'description',
  'actionLabel',
  'ariaLabel',
  'roleLabel',
  'placeholder',
  'message',
]);

const IGNORED_EXACT_STRINGS = new Set([
  'LARAS',
  'laraslernen.com',
  '99+',
  '⌘K',
  'Ctrl+K',
  'ID',
  'EN',
  'DE',
  'RPS',
  'CPL',
  'CPMK',
  'NIM',
  'CSV',
  'PDF',
  'JSON',
  'URL',
  'AI',
  'HTTP',
  'HTTPS',
  'API',
  'OCR',
  'CEFR',
]);

const TECHNICAL_SINGLE_WORDS = new Set([
  'button',
  'submit',
  'reset',
  'text',
  'password',
  'email',
  'search',
  'number',
  'checkbox',
  'radio',
  'hidden',
  'file',
  'dialog',
  'alert',
  'status',
  'polite',
  'assertive',
  'true',
  'false',
  'null',
  'undefined',
  'open',
  'closed',
  'resolved',
  'pending',
  'saved',
  'saving',
  'unsaved',
  'offline',
  'error',
  'success',
  'info',
  'warning',
  'danger',
  'light',
  'dark',
  'system',
  'compact',
  'full',
  'icon',
  'row',
  'yours',
  'theirs',
  'dosen',
  'mahasiswa',
  'admin',
  'guest',
  'lecturer',
  'student',
  'primary',
  'secondary',
  'list',
  'detail',
  'dashboard',
  'chat',
  'ltr',
  'rtl',
  'id',
  'en',
  'de',
  'login',
  'forgot',
  'start',
  'end',
  'center',
  'smooth',
  'auto',
  'none',
  'asc',
  'desc',
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);

function shouldSkipPath(relPosix: string): boolean {
  if (!/\.(ts|tsx)$/.test(relPosix)) return true;
  if (relPosix.endsWith('.d.ts')) return true;
  if (relPosix.startsWith('src/i18n/')) return true;
  if (relPosix.startsWith('src/data/')) return true;
  if (relPosix.includes('__tests__') || relPosix.endsWith('.test.ts')) return true;
  if (/seed/i.test(path.basename(relPosix))) return true;
  return false;
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '(?:.+/)?')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]');
  return new RegExp(`^${escaped}$`);
}

function collectFilesRecursive(dir: string, out: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
        continue;
      }
      collectFilesRecursive(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
}

function resolveTargets(patterns: string[]): string[] {
  const results = new Set<string>();
  const inputs = patterns.length > 0 ? patterns : ['src/components'];

  for (const raw of inputs) {
    const hasGlob = /[*?[\]{}]/.test(raw);
    if (!hasGlob) {
      const abs = path.resolve(ROOT_DIR, raw);
      if (!fs.existsSync(abs)) {
        console.error(`[i18n:scan] Path not found: ${raw}`);
        continue;
      }
      const stat = fs.statSync(abs);
      if (stat.isFile()) {
        const rel = path.relative(ROOT_DIR, abs).split(path.sep).join('/');
        if (!shouldSkipPath(rel)) results.add(abs);
      } else if (stat.isDirectory()) {
        const files: string[] = [];
        collectFilesRecursive(abs, files);
        for (const f of files) {
          const rel = path.relative(ROOT_DIR, f).split(path.sep).join('/');
          if (!shouldSkipPath(rel)) results.add(f);
        }
      }
    } else {
      const normalized = raw.replace(/^\.\//, '').split(path.sep).join('/');
      const re = globToRegExp(normalized);
      const all: string[] = [];
      collectFilesRecursive(path.join(ROOT_DIR, 'src'), all);
      for (const f of all) {
        const rel = path.relative(ROOT_DIR, f).split(path.sep).join('/');
        if (re.test(rel) && !shouldSkipPath(rel)) {
          results.add(f);
        }
      }
    }
  }

  return [...results].sort();
}

function looksLikeCssClassList(text: string): boolean {
  if (/\b(?:bg|text|border|px|py|pl|pr|pt|pb|mx|my|mt|mb|ml|mr|gap|rounded|flex|grid|items|justify|w|h|min-w|min-h|max-w|max-h|opacity|translate|scale|rotate|shadow|ring|focus|hover|dark|sm|md|lg|xl|col-span|space-[xy]|divide-[xy]|font|leading|tracking|transition|duration|z|inset|top|bottom|left|right)-/.test(text)) {
    return true;
  }
  if (/var\(--[a-z0-9-]+\)/.test(text)) return true;
  return false;
}

function isLikelyUserFacingText(raw: string): boolean {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 2) return false;
  if (!/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(text)) return false;
  if (IGNORED_EXACT_STRINGS.has(text)) return false;
  if (TECHNICAL_SINGLE_WORDS.has(text)) return false;

  // Ignore URLs, paths, emails, MIME types, storage keys, CSS, template-only placeholders
  if (/^(https?:\/\/|mailto:|data:|\/api\/|\/[a-z0-9/_-]+$)/i.test(text)) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return false;
  if (/^[a-z]+\/[a-z0-9.+-]+$/i.test(text)) return false;
  if (/^(laras|larasv2)[-_][a-z0-9-_.:]+$/i.test(text)) return false;
  if (/^[a-z]{2}(-[A-Z]{2})?$/.test(text)) return false;
  if (/^[A-Z0-9_]+$/.test(text)) return false; // SCREAMING_SNAKE_CASE constants
  if (/^[a-z][a-z0-9]*([_-][a-z0-9]+)+$/.test(text)) return false; // snake_case / kebab-case ids
  if (/^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9_]+)+$/.test(text)) return false; // dotted i18n keys / object paths
  if (looksLikeCssClassList(text)) return false;
  if (/^\$\{[^}]+\}$/.test(text)) return false;
  // Strip `${...}` expressions to see if any real human words remain
  const withoutInterp = text.replace(/\$\{[^}]*\}/g, '').trim();
  if (withoutInterp.length < 2 || !/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/.test(withoutInterp)) {
    return false;
  }

  return true;
}

/**
 * Strips block comments and line comments while keeping exact newline offsets.
 */
function stripCommentsPreservingLines(source: string): string {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (inSingle) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }
    if (inTemplate) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '`') inTemplate = false;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < source.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }

    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '`') inTemplate = true;

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Blanks out `className="..."` and `className={...}` spans (preserving newlines)
 * so class strings are never flagged by ternary/literal heuristics.
 */
function blankClassNameAttributes(source: string): string {
  const chars = source.split('');
  const re = /\bclassName\s*=\s*/g;
  let match: RegExpExecArray | null;

  while ((match = re.exec(source)) !== null) {
    let i = match.index + match[0].length;
    const open = source[i];
    if (open === '"' || open === "'") {
      chars[i] = ' ';
      i += 1;
      while (i < source.length && source[i] !== open) {
        if (source[i] === '\\' && i + 1 < source.length) {
          if (chars[i] !== '\n') chars[i] = ' ';
          if (chars[i + 1] !== '\n') chars[i + 1] = ' ';
          i += 2;
          continue;
        }
        if (chars[i] !== '\n') chars[i] = ' ';
        i += 1;
      }
      if (i < source.length) chars[i] = ' ';
    } else if (open === '{') {
      let depth = 0;
      while (i < source.length) {
        const c = source[i];
        if (c === '{') depth += 1;
        else if (c === '}') {
          depth -= 1;
          if (chars[i] !== '\n') chars[i] = ' ';
          i += 1;
          if (depth === 0) break;
          continue;
        }
        if (chars[i] !== '\n') chars[i] = ' ';
        i += 1;
      }
    }
  }

  return chars.join('');
}

/**
 * Blanks out `t(...)` / `tFn(...)` / `console.*(...)` calls (preserving newlines).
 */
function blankIgnoredCalls(source: string): string {
  const chars = source.split('');
  const re = /(?<![A-Za-z0-9_$])(?:t|tFn|console\.(?:log|warn|error|info|debug))\s*\(/g;
  let match: RegExpExecArray | null;

  while ((match = re.exec(source)) !== null) {
    let i = match.index + match[0].length - 1; // at '('
    let depth = 0;
    let quote: string | null = null;
    while (i < source.length) {
      const c = source[i];
      if (quote) {
        if (c === '\\' && i + 1 < source.length) {
          if (chars[i] !== '\n') chars[i] = ' ';
          if (chars[i + 1] !== '\n') chars[i + 1] = ' ';
          i += 2;
          continue;
        }
        if (c === quote) quote = null;
      } else {
        if (c === "'" || c === '"' || c === '`') quote = c;
        else if (c === '(') depth += 1;
        else if (c === ')') {
          depth -= 1;
          if (chars[i] !== '\n') chars[i] = ' ';
          i += 1;
          if (depth === 0) break;
          continue;
        }
      }
      if (chars[i] !== '\n') chars[i] = ' ';
      i += 1;
    }
  }

  return chars.join('');
}

function lineNumberAt(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (source[i] === '\n') line += 1;
  }
  return line;
}

export function scanSource(filePath: string, rawSource: string): FileScanResult {
  const relFile = path.relative(ROOT_DIR, filePath).split(path.sep).join('/');
  const isTsx = filePath.endsWith('.tsx');
  const rawLines = rawSource.split('\n');

  const withoutComments = stripCommentsPreservingLines(rawSource);
  const cleaned = blankIgnoredCalls(blankClassNameAttributes(withoutComments));

  const findings: ScanFinding[] = [];
  const seen = new Set<string>();

  const addFinding = (line: number, kind: FindingKind, text: string) => {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!isLikelyUserFacingText(normalized)) return;
    const rawLine = (rawLines[line - 1] ?? '').trim();
    // Skip import/export lines and type definitions
    if (/^(?:import|export\s+type|type\s+\w+\s*=|interface\s+\w+)/.test(rawLine)) return;
    const key = `${line}:${normalized}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      line,
      kind,
      text: normalized,
      snippet: rawLine.slice(0, 120),
    });
  };

  // 1. User-facing JSX props with literal string values (e.g. placeholder="...", aria-label={'...'})
  if (isTsx) {
    const propNames = [...USER_FACING_PROPS].join('|');
    const propDirectRe = new RegExp(
      `\\b(${propNames})\\s*=\\s*(?:"([^"\\n]+)"|'([^'\\n]+)'|\\{\\s*(?:"([^"\\n]+)"|'([^'\\n]+)'|\`([^\`\\n]+)\`)\\s*\\})`,
      'g'
    );
    let m: RegExpExecArray | null;
    while ((m = propDirectRe.exec(cleaned)) !== null) {
      const value = m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6] ?? '';
      addFinding(lineNumberAt(cleaned, m.index), 'prop-literal', value);
    }

    // 2. Inline JSX text between > and < (excluding => and TS comparison/generic contexts)
    const jsxTextRe = /([A-Za-z0-9"'}\])\/])>([^<>{}\n]+)<\/?[A-Za-z]/g;
    while ((m = jsxTextRe.exec(cleaned)) !== null) {
      const text = m[2].trim();
      if (!text) continue;
      // Avoid matching TypeScript generics like Record<string, number> or Array<T>
      if (/^[=,;:|&?:)]/.test(text)) continue;
      if (/\b(?:return|const|let|var|typeof|instanceof|extends)\b/.test(text)) continue;
      addFinding(lineNumberAt(cleaned, m.index + 2), 'jsx-text', text);
    }

    // 3. Multi-line JSX text lines (standalone text or text mixed with {expr} inside JSX)
    const cleanedLines = cleaned.split('\n');
    for (let idx = 0; idx < cleanedLines.length; idx += 1) {
      const line = cleanedLines[idx].trim();
      if (!line) continue;
      // Skip lines containing tags, quotes, semicolons, arrows, assignments, or code keywords
      if (/[<>=;[\]`'"]/.test(line)) continue;
      if (/^(?:import|export|const|let|var|return|if|else|for|while|switch|case|default|break|continue|try|catch|finally|throw|type|interface|class|function|async|await)\b/.test(line)) {
        continue;
      }
      // Strip inline `{...}` expressions to inspect any surrounding literal JSX text
      const strippedExpr = line.replace(/\{[^{}]*\}/g, ' ').replace(/\s+/g, ' ').trim();
      if (!strippedExpr || /[(){}]/.test(strippedExpr)) continue;
      // Must be inside JSX (previous non-empty line ends with '>' or is JSX text or '}')
      let prev = '';
      for (let p = idx - 1; p >= Math.max(0, idx - 3); p -= 1) {
        const candidate = cleanedLines[p].trim();
        if (candidate) {
          prev = candidate;
          break;
        }
      }
      let next = '';
      for (let n = idx + 1; n <= Math.min(cleanedLines.length - 1, idx + 3); n += 1) {
        const candidate = cleanedLines[n].trim();
        if (candidate) {
          next = candidate;
          break;
        }
      }
      if ((prev.endsWith('>') || prev.endsWith('}') || prev.endsWith("{' '}")) && (next.startsWith('<') || next.startsWith('{'))) {
        addFinding(idx + 1, 'jsx-text', strippedExpr);
      }
    }
  }

  // 4. Toast / error / notice literal strings
  const toastErrorRe =
    /\b(?:pushToast|setError|setReauthError|setGuestNotice|setNotice)\s*\(\s*(?:"([^"\n]+)"|'([^'\n]+)'|`([^`\n]+)`)/g;
  let m: RegExpExecArray | null;
  while ((m = toastErrorRe.exec(cleaned)) !== null) {
    const value = m[1] ?? m[2] ?? m[3] ?? '';
    addFinding(lineNumberAt(cleaned, m.index), 'toast-or-error', value);
  }

  // Error fallback strings: err instanceof Error ? err.message : '...'
  const errFallbackRe = /err\.message\s*:\s*(?:"([^"\n]+)"|'([^'\n]+)'|`([^`\n]+)`)/g;
  while ((m = errFallbackRe.exec(cleaned)) !== null) {
    const value = m[1] ?? m[2] ?? m[3] ?? '';
    addFinding(lineNumberAt(cleaned, m.index), 'toast-or-error', value);
  }

  // 5. Simple & chained ternary string branches (both branches or single-branch literal)
  const ternaryLeftRe = /\?(?![.?])\s*(?:"([^"\n]+)"|'([^'\n]+)'|`([^`\n]+)`)\s*:/g;
  while ((m = ternaryLeftRe.exec(cleaned)) !== null) {
    const left = m[1] ?? m[2] ?? m[3] ?? '';
    addFinding(lineNumberAt(cleaned, m.index), 'ternary-string', left);
  }
  const ternaryRightRe = /\?(?![.?])[^?\n;{}]*:\s*(?:"([^"\n]+)"|'([^'\n]+)'|`([^`\n]+)`)/g;
  while ((m = ternaryRightRe.exec(cleaned)) !== null) {
    const right = m[1] ?? m[2] ?? m[3] ?? '';
    addFinding(lineNumberAt(cleaned, m.index), 'ternary-string', right);
  }

  // Also check JSX default prop initializers & JSX fallback literals like {val || '(Kosong)'}
  if (isTsx) {
    const defaultParamRe =
      /\b(?:title|description|label|confirmLabel|cancelLabel|actionLabel|retryLabel)\s*=\s*(?:"([^"\n]+)"|'([^'\n]+)')/g;
    while ((m = defaultParamRe.exec(cleaned)) !== null) {
      const value = m[1] ?? m[2] ?? '';
      addFinding(lineNumberAt(cleaned, m.index), 'prop-literal', value);
    }

    const jsxFallbackRe = /\{\s*[A-Za-z0-9_.]+\s*(?:\|\||\?\?)\s*(?:"([^"\n]+)"|'([^'\n]+)')\s*\}/g;
    while ((m = jsxFallbackRe.exec(cleaned)) !== null) {
      const value = m[1] ?? m[2] ?? '';
      addFinding(lineNumberAt(cleaned, m.index), 'jsx-text', value);
    }
  }

  // 6. UI copy object properties (e.g. label: '...', title: '...', description: '...')
  const uiPropNames = [...UI_OBJECT_PROPS].join('|');
  const uiPropRe = new RegExp(
    `\\b(${uiPropNames})\\s*:\\s*(?:"([^"\\n]+)"|'([^'\\n]+)'|\`([^\`\\n]+)\`)`,
    'g'
  );
  while ((m = uiPropRe.exec(cleaned)) !== null) {
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    // Skip TypeScript type annotations or `new ApiError({ ..., message: '401' })`
    addFinding(lineNumberAt(cleaned, m.index), 'ui-property', value);
  }

  findings.sort((a, b) => a.line - b.line);

  return {
    file: relFile,
    count: findings.length,
    findings,
  };
}

function main(): void {
  const args = process.argv.slice(2);
  let jsonOutput = false;
  const targets: string[] = [];

  for (const arg of args) {
    if (arg === '--json') {
      jsonOutput = true;
    } else if (arg === '--') {
      continue;
    } else {
      targets.push(arg);
    }
  }

  const files = resolveTargets(targets);
  const results = files.map((file) =>
    scanSource(file, fs.readFileSync(file, 'utf8'))
  );

  // Sort by count descending, then filename ascending
  results.sort((a, b) => b.count - a.count || a.file.localeCompare(b.file));
  const totalFindings = results.reduce((sum, r) => sum + r.count, 0);

  if (jsonOutput) {
    console.log(
      JSON.stringify(
        {
          totalFiles: results.length,
          totalFindings,
          files: results,
        },
        null,
        2
      )
    );
    return;
  }

  console.log(
    `i18n:scan — scanned ${results.length} file(s), found ${totalFindings} likely hard-coded string(s)\n`
  );
  for (const r of results) {
    console.log(`${String(r.count).padStart(4)}  ${r.file}`);
    for (const f of r.findings) {
      console.log(`        L${f.line} [${f.kind}] "${f.text}"`);
    }
  }
}

main();
