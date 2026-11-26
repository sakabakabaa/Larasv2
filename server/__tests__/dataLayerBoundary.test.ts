import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(fullPath);
    }
  }
  return out;
}

function toRelPosix(absPath: string): string {
  return path.relative(ROOT_DIR, absPath).split(path.sep).join('/');
}

test('src files outside src/data do not import or reference seedData', () => {
  const violations: string[] = [];
  for (const file of collectFiles(SRC_DIR)) {
    const rel = toRelPosix(file);
    if (rel.startsWith('src/data/')) continue;
    const content = fs.readFileSync(file, 'utf8');
    if (/\bseedData\b/.test(content)) {
      violations.push(rel);
    }
  }
  assert.deepEqual(
    violations,
    [],
    `Found direct seedData usage outside src/data/: ${violations.join(', ')}`
  );
});

test('src files outside src/data/api do not call raw fetch( or import apiClient', () => {
  const fetchViolations: string[] = [];
  const legacyClientViolations: string[] = [];

  for (const file of collectFiles(SRC_DIR)) {
    const rel = toRelPosix(file);
    if (rel.startsWith('src/data/api/')) continue;
    const content = fs.readFileSync(file, 'utf8');
    if (/(?<![\w$.])fetch\s*\(/.test(content)) {
      fetchViolations.push(rel);
    }
    if (/apiClient/.test(content)) {
      legacyClientViolations.push(rel);
    }
  }

  assert.deepEqual(
    fetchViolations,
    [],
    `Found raw fetch( calls outside src/data/api/: ${fetchViolations.join(', ')}`
  );
  assert.deepEqual(
    legacyClientViolations,
    [],
    `Found legacy apiClient references outside src/data/api/: ${legacyClientViolations.join(', ')}`
  );
});
