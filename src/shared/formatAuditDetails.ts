/**
 * Formats audit log detail strings for human readers (especially raw JSON diffs
 * produced by grading/submission repositories like `Before: {...}. After: {...}`).
 * Pure function with no React or server dependencies.
 */

const FIELD_LABELS: Record<string, string> = {
  score: 'Score',
  overrideScore: 'Override score',
  released: 'Released',
  status: 'Status',
  feedback: 'Feedback',
  aiFeedback: 'AI feedback',
  rubricScores: 'Rubric scores',
  reason: 'Reason',
};

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 60 ? `${trimmed.slice(0, 57)}...` : trimmed;
  }
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
  if (typeof value === 'object') {
    const count = Object.keys(value as Record<string, unknown>).length;
    return `${count} item${count === 1 ? '' : 's'}`;
  }
  return String(value);
}

function labelForKey(key: string): string {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (ch) => ch.toUpperCase());
}

/** Extract a balanced JSON object starting at `startIdx`, returning its slice and end index. */
function extractJsonObject(text: string, startIdx: number): { json: string; end: number } | null {
  if (text[startIdx] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return { json: text.slice(startIdx, i + 1), end: i + 1 };
      }
    }
  }
  return null;
}

function safeParseObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function formatAuditDetails(details: string): string {
  if (!details) return '';
  const trimmed = details.trim();
  const beforePrefix = /^Before:\s*/.exec(trimmed);
  if (!beforePrefix) return details;

  const beforeObjSlice = extractJsonObject(trimmed, beforePrefix[0].length);
  if (!beforeObjSlice) return details;

  const afterRest = trimmed.slice(beforeObjSlice.end);
  const afterPrefix = /^\.\s*After:\s*/.exec(afterRest);
  if (!afterPrefix) return details;

  const afterStart = beforeObjSlice.end + afterPrefix[0].length;
  const afterObjSlice = extractJsonObject(trimmed, afterStart);
  if (!afterObjSlice) return details;

  const before = safeParseObject(beforeObjSlice.json);
  const after = safeParseObject(afterObjSlice.json);
  if (!before || !after) return details;

  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));
  const parts: string[] = [];
  for (const key of keys) {
    const prev = before[key];
    const next = after[key];
    if (JSON.stringify(prev) === JSON.stringify(next)) continue;
    parts.push(`${labelForKey(key)}: ${formatValue(prev)} → ${formatValue(next)}`);
  }

  // Handle trailing flags/reasons like ". feedbackChanged: true, rubricChanged: true. Reason: lecturer grading."
  const tail = trimmed
    .slice(afterObjSlice.end)
    .replace(/^\.\s*/, '')
    .replace(/\.$/, '')
    .trim();
  if (tail) {
    const reasonMatch = /(?:^|\.\s*)Reason:\s*(.+)$/i.exec(tail);
    const flagsPart = reasonMatch ? tail.slice(0, reasonMatch.index).trim() : tail;
    if (flagsPart) {
      for (const token of flagsPart.split(/\s*,\s*/)) {
        if (/^feedbackChanged:\s*true$/i.test(token)) parts.push('Feedback updated');
        else if (/^rubricChanged:\s*true$/i.test(token)) parts.push('Rubric updated');
        else if (!/:\s*false$/i.test(token)) parts.push(token);
      }
    }
    if (reasonMatch?.[1]?.trim()) {
      parts.push(`Reason: ${reasonMatch[1].trim()}`);
    }
  }

  return parts.length > 0 ? parts.join(' · ') : 'No field changes';
}

export function formatAuditTarget(target: string): string {
  if (!target) return '';
  const parts = target.split(/\s*·\s*/).map((part) => {
    const p = part.trim();
    if (/^(stu|dos|adm)-/i.test(p)) {
      return p.replace(/^(stu|dos|adm)-/i, '').replace(/[-_]+/g, ' ');
    }
    if (/^(asg|sub|ls|crs)-\d{8,}/i.test(p)) {
      return p.startsWith('asg-')
        ? 'Assignment'
        : p.startsWith('sub-')
        ? 'Submission'
        : p.startsWith('ls-')
        ? 'Live class'
        : 'Course';
    }
    return p;
  });
  return parts.join(' · ');
}
