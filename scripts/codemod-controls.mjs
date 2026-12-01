#!/usr/bin/env node
/**
 * Idempotent codemod that migrates native <select> and date/time <input> elements
 * under src/ to the macOS-style drop-in controls in src/components/ui/controls.
 *
 * Usage:
 *   node scripts/codemod-controls.mjs --dry-run
 *   node scripts/codemod-controls.mjs
 *   node scripts/codemod-controls.mjs --root path/to/src --dry-run
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const rootArgIdx = args.indexOf('--root');
const SRC_ROOT = path.resolve(
  rootArgIdx >= 0 && args[rootArgIdx + 1] ? args[rootArgIdx + 1] : 'src'
);
const CONTROLS_DIR = path.join(SRC_ROOT, 'components', 'ui', 'controls');

const INPUT_TYPE_TO_COMPONENT = {
  date: 'DateField',
  time: 'TimeField',
  'datetime-local': 'DateTimeField',
};

function walkTsx(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full === CONTROLS_DIR || entry.name === '__tests__' || entry.name === 'node_modules') {
        continue;
      }
      walkTsx(full, out);
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.tsx') &&
      !entry.name.endsWith('.test.tsx') &&
      !entry.name.endsWith('.spec.tsx')
    ) {
      out.push(full);
    }
  }
  return out.sort();
}

function lineNumberAt(src, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (src.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Finds the end index (exclusive, right after `>`) of a JSX opening/self-closing tag
 * starting at `startIdx` (`<`), respecting quoted strings, template literals, and `{}` expressions.
 */
function findTagEnd(src, startIdx) {
  let i = startIdx + 1;
  let braceDepth = 0;
  let quote = null;
  const len = src.length;

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }

    // Comments inside JSX expressions
    if (braceDepth > 0 && ch === '/' && next === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i += 1;
      continue;
    }
    if (braceDepth > 0 && ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      i += 1;
      continue;
    }

    if (ch === '{') {
      braceDepth += 1;
      i += 1;
      continue;
    }

    if (ch === '}') {
      if (braceDepth > 0) braceDepth -= 1;
      i += 1;
      continue;
    }

    if (braceDepth === 0 && ch === '>') {
      return i + 1;
    }
    i += 1;
  }
  return -1;
}

/**
 * Finds the matching `</select>` tag for a `<select ...>` whose opening tag ends at `afterOpenIdx`.
 */
function findClosingSelect(src, afterOpenIdx) {
  const tagRe = /<(\/?)select(?=[\s/>])/g;
  tagRe.lastIndex = afterOpenIdx;
  let depth = 1;
  let match;
  while ((match = tagRe.exec(src)) !== null) {
    if (match[1] === '/') {
      depth -= 1;
      if (depth === 0) {
        const closeEnd = src.indexOf('>', match.index);
        return closeEnd === -1 ? null : { start: match.index, end: closeEnd + 1 };
      }
    } else {
      const openEnd = findTagEnd(src, match.index);
      if (openEnd !== -1 && !src.slice(match.index, openEnd).trimEnd().endsWith('/>')) {
        depth += 1;
      }
    }
  }
  return null;
}

function checkUnsafeSelect(attrs) {
  const reasons = [];
  if (/(?:^|\s)multiple(?:=|\s|$|\/)/i.test(attrs)) reasons.push('has `multiple`');
  if (/(?:^|\s)ref\s*=/.test(attrs)) reasons.push('has `ref`');
  if (/(?:^|\s)size\s*=/.test(attrs)) reasons.push('has `size`');
  if (/selectedOptions|selectedIndex/.test(attrs)) reasons.push('uses `selectedOptions`/`selectedIndex`');
  if (/onChange\s*=\s*\{[\s\S]*?currentTarget/.test(attrs)) {
    reasons.push('inline `onChange` references `currentTarget`');
  }
  return reasons;
}

function checkUnsafeInput(attrs) {
  const reasons = [];
  if (/(?:^|\s)ref\s*=/.test(attrs)) reasons.push('has `ref`');
  if (/(?:^|\s)list\s*=/.test(attrs)) reasons.push('has `list` (datalist)');
  return reasons;
}

function removeTypeAttr(tagText) {
  // Remove type="date" | type='date' | type={"date"} | type={'date'}
  return tagText
    .replace(/\s+type\s*=\s*(?:"(?:date|time|datetime-local)"|'(?:date|time|datetime-local)'|\{\s*['"](?:date|time|datetime-local)['"]\s*\})/, '')
    .replace(/<input\b/, '<__COMPONENT__');
}

function toPosixRelativeImport(fromFile, targetDir) {
  let rel = path.relative(path.dirname(fromFile), targetDir).split(path.sep).join('/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return rel;
}

function ensureImports(src, filePath, neededSet) {
  const needed = [...neededSet].sort();
  if (needed.length === 0) return src;

  const importPath = toPosixRelativeImport(filePath, CONTROLS_DIR);
  const escapedPath = importPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existingRe = new RegExp(
    `import\\s*\\{([^}]+)\\}\\s*from\\s*['"]${escapedPath}(?:/index)?['"];?`
  );

  const match = existingRe.exec(src);
  if (match) {
    const existingNames = match[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const merged = [...new Set([...existingNames, ...needed])].sort();
    if (merged.length === existingNames.length) return src;
    const replacement = `import { ${merged.join(', ')} } from '${importPath}';`;
    return src.slice(0, match.index) + replacement + src.slice(match.index + match[0].length);
  }

  // Also check if each symbol is already imported individually from controls/<Name>
  const missing = needed.filter((name) => {
    const singleRe = new RegExp(
      `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"][^'"]*ui/controls`
    );
    return !singleRe.test(src);
  });
  if (missing.length === 0) return src;

  const importLine = `import { ${missing.join(', ')} } from '${importPath}';`;
  const eol = src.includes('\r\n') ? '\r\n' : '\n';

  // Insert right after the last top-level import statement
  const importBlockRe = /^import[\s\S]*?from\s+['"][^'"]+['"];?[ \t]*$/gm;
  let lastImportEnd = 0;
  let m;
  while ((m = importBlockRe.exec(src)) !== null) {
    lastImportEnd = m.index + m[0].length;
  }

  if (lastImportEnd > 0) {
    return src.slice(0, lastImportEnd) + eol + importLine + src.slice(lastImportEnd);
  }
  return importLine + eol + src;
}

function transformFile(filePath, src) {
  const edits = [];
  const skipped = [];
  const neededImports = new Set();
  const counts = { Select: 0, DateField: 0, TimeField: 0, DateTimeField: 0 };

  const tagStartRe = /<(select|input)(?=[\s/>])/g;
  let match;

  while ((match = tagStartRe.exec(src)) !== null) {
    const tagName = match[1];
    const startIdx = match.index;
    const endIdx = findTagEnd(src, startIdx);
    if (endIdx === -1) continue;

    const fullTag = src.slice(startIdx, endIdx);
    const attrs = fullTag.slice(1 + tagName.length, fullTag.endsWith('/>') ? -2 : -1);
    const line = lineNumberAt(src, startIdx);

    if (tagName === 'select') {
      const reasons = checkUnsafeSelect(attrs);
      if (reasons.length > 0) {
        skipped.push({ filePath, line, element: '<select>', reason: reasons.join(', ') });
        continue;
      }
      const isSelfClosing = fullTag.trimEnd().endsWith('/>');
      if (isSelfClosing) {
        edits.push({ start: startIdx, end: startIdx + 7, text: '<Select' });
      } else {
        const closing = findClosingSelect(src, endIdx);
        if (!closing) {
          skipped.push({ filePath, line, element: '<select>', reason: 'unmatched closing </select>' });
          continue;
        }
        edits.push({ start: startIdx, end: startIdx + 7, text: '<Select' });
        edits.push({ start: closing.start, end: closing.end, text: '</Select>' });
      }
      counts.Select += 1;
      neededImports.add('Select');
      continue;
    }

    // tagName === 'input'
    const staticTypeMatch =
      /(?:^|\s)type\s*=\s*(?:"([^"]+)"|'([^']+)'|\{\s*['"]([^'"]+)['"]\s*\})/.exec(attrs);
    const dynamicTypeMatch = /(?:^|\s)type\s*=\s*\{(?!\s*['"][^'"]+['"]\s*\})/.exec(attrs);

    if (dynamicTypeMatch) {
      skipped.push({
        filePath,
        line,
        element: '<input type={...}>',
        reason: 'dynamic type expression',
      });
      continue;
    }

    const typeVal = staticTypeMatch
      ? staticTypeMatch[1] ?? staticTypeMatch[2] ?? staticTypeMatch[3]
      : null;

    if (!typeVal || !(typeVal in INPUT_TYPE_TO_COMPONENT)) {
      continue;
    }

    const component = INPUT_TYPE_TO_COMPONENT[typeVal];
    const reasons = checkUnsafeInput(attrs);
    if (reasons.length > 0) {
      skipped.push({
        filePath,
        line,
        element: `<input type="${typeVal}">`,
        reason: reasons.join(', '),
      });
      continue;
    }

    let replaced = removeTypeAttr(fullTag).replace('<__COMPONENT__', `<${component}`);
    let replaceEnd = endIdx;
    if (!replaced.trimEnd().endsWith('/>')) {
      // Convert <input ...></input> or unclosed <input ...> to self-closing <Component ... />
      const after = src.slice(endIdx);
      const closeInput = /^\s*<\/input>/.exec(after);
      if (closeInput) {
        replaceEnd = endIdx + closeInput[0].length;
      }
      replaced = replaced.slice(0, -1).trimEnd() + ' />';
    }

    edits.push({ start: startIdx, end: replaceEnd, text: replaced });
    counts[component] += 1;
    neededImports.add(component);
  }

  const totalReplaced =
    counts.Select + counts.DateField + counts.TimeField + counts.DateTimeField;

  if (totalReplaced === 0) {
    return { nextSrc: src, totalReplaced: 0, counts, skipped };
  }

  // Apply edits from end to start so offsets stay valid
  edits.sort((a, b) => b.start - a.start);
  let nextSrc = src;
  for (const edit of edits) {
    nextSrc = nextSrc.slice(0, edit.start) + edit.text + nextSrc.slice(edit.end);
  }

  nextSrc = ensureImports(nextSrc, filePath, neededImports);
  return { nextSrc, totalReplaced, counts, skipped };
}

const files = walkTsx(SRC_ROOT);
let grandTotal = 0;
let changedFiles = 0;
const allSkipped = [];

for (const filePath of files) {
  const original = fs.readFileSync(filePath, 'utf8');
  const { nextSrc, totalReplaced, counts, skipped } = transformFile(filePath, original);
  allSkipped.push(...skipped);

  if (totalReplaced > 0 && nextSrc !== original) {
    changedFiles += 1;
    grandTotal += totalReplaced;
    const rel = path.relative(process.cwd(), filePath).split(path.sep).join('/');
    const parts = Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${k}:${n}`)
      .join(', ');
    console.log(`${DRY_RUN ? '[dry-run] ' : ''}${rel}: ${totalReplaced} (${parts})`);
    if (!DRY_RUN) {
      fs.writeFileSync(filePath, nextSrc, 'utf8');
    }
  }
}

console.log('');
console.log(
  `${DRY_RUN ? 'Dry run complete' : 'Migration complete'}: ${grandTotal} replacement(s) across ${changedFiles} file(s).`
);

if (allSkipped.length > 0) {
  console.log('');
  console.log(`Skipped ${allSkipped.length} location(s) for manual review:`);
  for (const item of allSkipped) {
    const rel = path.relative(process.cwd(), item.filePath).split(path.sep).join('/');
    console.log(`  - ${rel}:${item.line} ${item.element} (${item.reason})`);
  }
}
