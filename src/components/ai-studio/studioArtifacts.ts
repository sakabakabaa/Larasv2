import type { ActivityElement, ActivityMeta } from '../../types/lms';
import type {
  CreateAssignmentActionPayload,
  CreateLessonActionPayload,
  CreateLiveSessionActionPayload,
  LecturerActionType,
  UpdateVisualBlocksActionPayload,
} from '../../shared/lecturerAssistant';
import type { StudentStudioTurn } from '../../shared/studentStudio';
import type { ProposalTurnItem, StudioChatTurn } from './studioTypes';

export type StudioChartType = 'bar' | 'line' | 'area' | 'pie' | 'donut';

export interface StudioChartSeries {
  name: string;
  values: number[];
  color?: string;
}

export interface StudioChartSpec {
  type: StudioChartType;
  title: string;
  subtitle?: string;
  xLabel?: string;
  yLabel?: string;
  unit?: string;
  labels: string[];
  series: StudioChartSeries[];
}

export interface StudioChartArtifact {
  id: string;
  kind: 'chart';
  turnId: string;
  title: string;
  subtitle?: string;
  spec: StudioChartSpec;
  raw: string;
}

export interface StudioSvgArtifact {
  id: string;
  kind: 'svg';
  turnId: string;
  title: string;
  subtitle?: string;
  svg: string;
  raw: string;
}

export interface StudioVisualActivityArtifact {
  id: string;
  kind: 'visual_activity';
  turnId: string;
  title: string;
  subtitle?: string;
  actionType: LecturerActionType;
  courseId: string;
  elements: ActivityElement[];
  activities?: ActivityMeta[];
  proposalItem: ProposalTurnItem;
}

export interface StudioCourseDraftArtifact {
  id: string;
  kind: 'course_draft';
  turnId: string;
  title: string;
  subtitle?: string;
  actionType: LecturerActionType;
  courseId: string;
  proposalItem: ProposalTurnItem;
}

export type StudioArtifact =
  | StudioChartArtifact
  | StudioSvgArtifact
  | StudioVisualActivityArtifact
  | StudioCourseDraftArtifact;

const VALID_CHART_TYPES = new Set<StudioChartType>(['bar', 'line', 'area', 'pie', 'donut']);

/**
 * Safely parses and normalizes a fenced ```chart JSON specification.
 * Supports both multi-series `{ labels, series: [{ name, values }] }` and
 * shorthand `{ labels, values }` / `{ data: [{ label, value }] }` payloads.
 */
export function parseChartBlock(raw: string): StudioChartSpec | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  const rawType = typeof obj.type === 'string' ? obj.type.toLowerCase().trim() : 'bar';
  const type: StudioChartType = VALID_CHART_TYPES.has(rawType as StudioChartType)
    ? (rawType as StudioChartType)
    : 'bar';

  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : 'Data Chart';
  const subtitle =
    typeof obj.subtitle === 'string' && obj.subtitle.trim() ? obj.subtitle.trim() : undefined;
  const xLabel =
    typeof obj.xLabel === 'string' && obj.xLabel.trim() ? obj.xLabel.trim() : undefined;
  const yLabel =
    typeof obj.yLabel === 'string' && obj.yLabel.trim() ? obj.yLabel.trim() : undefined;
  const unit =
    typeof obj.unit === 'string' && obj.unit.trim() ? obj.unit.trim() : undefined;

  let labels: string[] = [];
  let series: StudioChartSeries[] = [];

  if (Array.isArray(obj.labels) && Array.isArray(obj.series)) {
    labels = obj.labels.map((l) => String(l ?? '')).slice(0, 40);
    for (const s of obj.series) {
      if (!s || typeof s !== 'object') continue;
      const rec = s as Record<string, unknown>;
      const rawVals = Array.isArray(rec.values)
        ? rec.values
        : Array.isArray(rec.data)
          ? rec.data
          : [];
      const values = labels.map((_, idx) => {
        const n = Number(rawVals[idx]);
        return Number.isFinite(n) ? n : 0;
      });
      if (values.length > 0) {
        series.push({
          name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Series ${series.length + 1}`,
          values,
          color: typeof rec.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(rec.color.trim())
            ? rec.color.trim()
            : undefined,
        });
      }
    }
  } else if (Array.isArray(obj.labels) && Array.isArray(obj.values)) {
    labels = obj.labels.map((l) => String(l ?? '')).slice(0, 40);
    const values = labels.map((_, idx) => {
      const n = Number((obj.values as unknown[])[idx]);
      return Number.isFinite(n) ? n : 0;
    });
    series = [{ name: yLabel || title, values }];
  } else if (Array.isArray(obj.data)) {
    const rows = obj.data.filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object')).slice(0, 40);
    labels = rows.map((r, i) => String(r.label ?? r.name ?? r.x ?? i + 1));
    const values = rows.map((r) => {
      const n = Number(r.value ?? r.y ?? r.count ?? 0);
      return Number.isFinite(n) ? n : 0;
    });
    if (labels.length > 0) {
      series = [{ name: yLabel || title, values }];
    }
  }

  if (labels.length === 0 || series.length === 0) return null;

  return {
    type,
    title,
    subtitle,
    xLabel,
    yLabel,
    unit,
    labels,
    series: series.slice(0, 6),
  };
}

/**
 * Sanitizes inline SVG markup from AI output so it can be rendered safely.
 * Rejects non-SVG roots and strips scripts, foreignObject, iframes, event handlers,
 * and javascript:/data:text/html links.
 */
export function sanitizeSvgMarkup(raw: string): string | null {
  const trimmed = raw.trim();
  const svgMatch = trimmed.match(/<svg[\s\S]*<\/svg>/i);
  if (!svgMatch) return null;

  let svg = svgMatch[0];
  // Strip dangerous elements completely
  svg = svg.replace(/<(script|foreignObject|iframe|object|embed|link|meta|base)\b[\s\S]*?<\/\1>/gi, '');
  svg = svg.replace(/<(script|foreignObject|iframe|object|embed|link|meta|base)\b[^>]*\/?>/gi, '');
  // Strip inline event handlers (onclick, onload, onerror, etc.)
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Strip javascript: and data:text/html URIs in href / xlink:href / src
  svg = svg.replace(
    /\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"\s*(?:javascript:|data:text\/html)[^"]*"|'\s*(?:javascript:|data:text\/html)[^']*')/gi,
    ''
  );
  // Ensure responsive sizing if missing width/height
  if (!/\bclass\s*=/i.test(svg.slice(0, svg.indexOf('>') + 1))) {
    svg = svg.replace(/<svg/i, '<svg class="w-full h-auto max-h-[520px]"');
  }
  return svg;
}

function extractSvgTitle(svg: string, fallbackIndex: number): string {
  const titleMatch = svg.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
  if (titleMatch && titleMatch[1].trim()) {
    return titleMatch[1].trim();
  }
  const ariaMatch = svg.match(/aria-label\s*=\s*["']([^"']{1,120})["']/i);
  if (ariaMatch && ariaMatch[1].trim()) {
    return ariaMatch[1].trim();
  }
  return `Diagram ${fallbackIndex}`;
}

export function extractFencedArtifactsFromMarkdown(
  markdown: string,
  turnId: string
): Array<StudioChartArtifact | StudioSvgArtifact> {
  const results: Array<StudioChartArtifact | StudioSvgArtifact> = [];
  const fenceRegex = /```(chart|svg)\s*\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = fenceRegex.exec(markdown)) !== null) {
    const lang = match[1].toLowerCase();
    const body = match[2];
    idx += 1;

    if (lang === 'chart') {
      const spec = parseChartBlock(body);
      if (spec) {
        results.push({
          id: `${turnId}:chart:${idx}`,
          kind: 'chart',
          turnId,
          title: spec.title,
          subtitle: spec.subtitle,
          spec,
          raw: body.trim(),
        });
      }
    } else if (lang === 'svg') {
      const sanitized = sanitizeSvgMarkup(body);
      if (sanitized) {
        results.push({
          id: `${turnId}:svg:${idx}`,
          kind: 'svg',
          turnId,
          title: extractSvgTitle(sanitized, idx),
          svg: sanitized,
          raw: body.trim(),
        });
      }
    }
  }

  return results;
}

function extractProposalTitle(item: ProposalTurnItem): { title: string; subtitle?: string } {
  const payload = item.proposal.payload as unknown as Record<string, unknown>;
  const rawTitle =
    (typeof payload.title === 'string' && payload.title.trim()) ||
    (typeof payload.targetTitle === 'string' && payload.targetTitle.trim()) ||
    (typeof payload.sessionTitle === 'string' && payload.sessionTitle.trim()) ||
    item.proposal.summary;

  return {
    title: rawTitle,
    subtitle: item.proposal.summary !== rawTitle ? item.proposal.summary : undefined,
  };
}

/**
 * Extracts all previewable artifacts across a Studio thread in chronological order:
 * charts, SVG diagrams, drafted interactive visual activities, and structured course drafts.
 */
export function extractThreadArtifacts(turns: StudioChatTurn[]): StudioArtifact[] {
  const artifacts: StudioArtifact[] = [];

  for (const turn of turns) {
    if (turn.role !== 'ai' || turn.isError) continue;

    // 1. Charts & SVG diagrams embedded in markdown
    const mdArtifacts = extractFencedArtifactsFromMarkdown(turn.text, turn.id);
    artifacts.push(...mdArtifacts);

    // 2. Structured lecturer action proposals (visual activities & course drafts)
    for (const item of turn.proposals ?? []) {
      const { title, subtitle } = extractProposalTitle(item);
      // Grade cards are complete in the chat itself; a second copy beside it would only be out of step.
      if (['update_scores', 'update_grade_setup', 'grading_step', 'change_course_item', 'people_step', 'tidy_files'].includes(item.proposal.actionType)) continue;
      const payload = item.proposal.payload as unknown as
        | CreateLessonActionPayload
        | CreateAssignmentActionPayload
        | CreateLiveSessionActionPayload
        | UpdateVisualBlocksActionPayload;

      const elements = Array.isArray((payload as { elements?: unknown }).elements)
        ? ((payload as { elements: ActivityElement[] }).elements)
        : [];
      const activities = Array.isArray((payload as { activities?: unknown }).activities)
        ? ((payload as { activities: ActivityMeta[] }).activities)
        : undefined;

      if (elements.length > 0) {
        artifacts.push({
          id: `${turn.id}:proposal:${item.proposal.id}`,
          kind: 'visual_activity',
          turnId: turn.id,
          title,
          subtitle,
          actionType: item.proposal.actionType,
          courseId: item.proposal.courseId,
          elements,
          activities,
          proposalItem: item,
        });
      } else {
        artifacts.push({
          id: `${turn.id}:proposal:${item.proposal.id}`,
          kind: 'course_draft',
          turnId: turn.id,
          title,
          subtitle,
          actionType: item.proposal.actionType,
          courseId: item.proposal.courseId,
          proposalItem: item,
        });
      }
    }
  }

  return artifacts;
}

export function chartSpecToCsv(spec: StudioChartSpec): string {
  const escape = (val: string | number) => {
    const s = String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['Label', ...spec.series.map((s) => s.name)].map(escape).join(',');
  const rows = spec.labels.map((label, idx) =>
    [label, ...spec.series.map((s) => s.values[idx] ?? 0)].map(escape).join(',')
  );
  return [header, ...rows].join('\n');
}

export interface StudentInteractivePracticeArtifact {
  id: string;
  kind: 'practice';
  turnId: string;
  courseId: string;
  title: string;
  subtitle?: string;
  elements: ActivityElement[];
  activities?: ActivityMeta[];
}

export type StudentStudioArtifact =
  | StudioChartArtifact
  | StudioSvgArtifact
  | StudentInteractivePracticeArtifact;

export function extractStudentThreadArtifacts(
  turns: StudentStudioTurn[],
  courseId: string
): StudentStudioArtifact[] {
  const artifacts: StudentStudioArtifact[] = [];
  for (const turn of turns) {
    if (turn.role !== 'ai' || turn.isError) continue;
    for (const pa of turn.practiceArtifacts ?? []) {
      if (Array.isArray(pa.elements) && pa.elements.length > 0) {
        artifacts.push({
          id: `${turn.id}:practice:${pa.id}`,
          kind: 'practice',
          turnId: turn.id,
          courseId,
          title: pa.title,
          subtitle: pa.subtitle,
          elements: pa.elements,
          activities: pa.activities,
        });
      }
    }
    const mdArtifacts = extractFencedArtifactsFromMarkdown(turn.text, turn.id);
    artifacts.push(...mdArtifacts);
  }
  return artifacts;
}
