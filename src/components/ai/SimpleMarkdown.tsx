import React from 'react';
import { BarChart3, ExternalLink, Sparkles } from 'lucide-react';
import { parseChartBlock, sanitizeSvgMarkup } from '../ai-studio/studioArtifacts';

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches **bold**, `code`, or *italic*
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-[var(--text-ink)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="px-1 py-0.5 rounded bg-[var(--bg-surface-3)] text-[11px] font-mono text-[var(--text-ink)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      nodes.push(token);
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

function parseTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = parseTableCells(trimmed);
  return cells.length >= 2 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

export interface MarkdownArtifactClick {
  kind: 'chart' | 'svg';
  raw: string;
  title: string;
}

export const SimpleMarkdown: React.FC<{
  content: string;
  className?: string;
  onOpenArtifact?: (artifact: MarkdownArtifactClick) => void;
}> = ({ content, className = '', onOpenArtifact }) => {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (with special artifact card handling for ```chart and ```svg)
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim().toLowerCase();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const rawBody = codeLines.join('\n').trim();

      if (lang === 'chart') {
        const spec = parseChartBlock(rawBody);
        if (spec) {
          blocks.push(
            <button
              key={blockKey++}
              type="button"
              onClick={() =>
                onOpenArtifact?.({ kind: 'chart', raw: rawBody, title: spec.title })
              }
              className="w-full text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--brand-action)]/45 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors group"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                    {spec.title}
                  </p>
                  <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                    {spec.type.toUpperCase()} · {spec.labels.length} points · {spec.series.length} series
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] shrink-0 group-hover:underline">
                <span>Preview</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </span>
            </button>
          );
          continue;
        }
      }

      if (lang === 'svg') {
        const sanitized = sanitizeSvgMarkup(rawBody);
        if (sanitized) {
          const titleMatch = sanitized.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
          const title = titleMatch?.[1]?.trim() || 'SVG Diagram';
          blocks.push(
            <button
              key={blockKey++}
              type="button"
              onClick={() =>
                onOpenArtifact?.({ kind: 'svg', raw: rawBody, title })
              }
              className="w-full text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--brand-action)]/45 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors group"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                    {title}
                  </p>
                  <p className="text-[11px] text-[var(--text-ink-3)]">
                    Interactive SVG Diagram
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] shrink-0 group-hover:underline">
                <span>Preview</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </span>
            </button>
          );
          continue;
        }
      }

      blocks.push(
        <pre
          key={blockKey++}
          className="overflow-x-auto rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] p-3 text-[11.5px] font-mono text-[var(--text-ink)] leading-relaxed"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Markdown table: header row + separator row
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableCells(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        bodyRows.push(parseTableCells(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={blockKey++}
          className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] my-1.5"
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70">
                {headers.map((h, idx) => (
                  <th key={idx} className="px-3 py-2 font-semibold text-[var(--text-ink)] whitespace-nowrap">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[var(--bg-surface-2)]/30">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-[var(--text-ink-2)] align-top">
                      {renderInline(row[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Heading (###, ##, #)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      blocks.push(
        <p
          key={blockKey++}
          className={
            level === 1
              ? 'font-semibold text-sm text-[var(--text-ink)] mt-2.5 first:mt-0'
              : 'font-semibold text-xs sm:text-sm text-[var(--text-ink)] mt-2 first:mt-0'
          }
        >
          {renderInline(text)}
        </p>
      );
      i += 1;
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={blockKey++} className="list-disc pl-4 space-y-1">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={blockKey++} className="list-decimal pl-4 space-y-1">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (group consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3}\s+|[-*•]\s+|\d+\.\s+)/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={blockKey++} className="leading-relaxed whitespace-pre-line">
        {renderInline(paraLines.join('\n'))}
      </p>
    );
  }

  return <div className={`space-y-2 text-xs sm:text-sm text-[var(--text-ink-2)] ${className}`}>{blocks}</div>;
};
