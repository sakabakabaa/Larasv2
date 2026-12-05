export type AiUsageRange = 'today' | '7d' | '30d' | 'month';

export type AiQuotaWarningStatus = 'normal' | 'approaching' | 'exceeded';

export interface AiQuotaDefaults {
  monthlyTokenLimit: number;
  monthlyGenerationLimit: number;
  warningThresholdPct: number;
}

export interface AiLecturerQuotaOverride {
  lecturerId: string;
  monthlyTokenLimit: number | null;
  monthlyGenerationLimit: number | null;
  note: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface AiFeatureUsageItem {
  feature: string;
  tokens: number;
  requests: number;
  sharePct: number;
}

export interface LecturerMonthlyUsageSummary {
  monthKey: string;
  resetsAt: string;
  tokensUsed: number;
  tokenLimit: number;
  tokenPct: number;
  generationsUsed: number;
  generationLimit: number;
  generationPct: number;
  requestsThisMonth: number;
  warningThresholdPct: number;
  tokenStatus: AiQuotaWarningStatus;
  generationStatus: AiQuotaWarningStatus;
  status: AiQuotaWarningStatus;
  hasCustomOverride: boolean;
  overrideNote: string | null;
  byFeature: AiFeatureUsageItem[];
}

export interface AdminAiDailyPoint {
  day: string;
  tokens: number;
  requests: number;
  generations: number;
}

export interface AdminAiLecturerRow {
  lecturerId: string;
  name: string;
  email: string;
  initials: string;
  rangeTokens: number;
  rangeRequests: number;
  rangeGenerations: number;
  monthlyTokens: number;
  tokenLimit: number;
  tokenPct: number;
  monthlyGenerations: number;
  generationLimit: number;
  generationPct: number;
  status: AiQuotaWarningStatus;
  hasCustomOverride: boolean;
  overrideTokenLimit: number | null;
  overrideGenerationLimit: number | null;
  overrideNote: string | null;
  topFeature: string | null;
  lastActiveDay: string | null;
}

export interface AdminAiStudentRow {
  studentId: string;
  name: string;
  nim: string | null;
  email: string;
  initials: string;
  rangeTokens: number;
  rangeRequests: number;
  monthlyTokens: number;
  monthlyRequests: number;
  coursesUsed: Array<{
    courseId: string;
    courseCode: string;
    requests: number;
    tokens: number;
  }>;
  lastActiveDay: string | null;
}

export interface AdminAiCourseUsageRow {
  courseId: string;
  code: string;
  title: string;
  lecturerName: string;
  studentRequests: number;
  studentTokens: number;
  uniqueStudents: number;
  lastActiveDay: string | null;
}

export interface AdminAiModelUsageRow {
  providerId: string;
  providerName: string;
  model: string;
  tokens: number;
  requests: number;
  sharePct: number;
}

export interface AdminAiUsageAnalytics {
  range: AiUsageRange;
  startDay: string;
  endDay: string;
  monthKey: string;
  resetsAt: string;
  geminiConfigured: boolean;
  activeProviderCount: number;
  totals: {
    tokens: number;
    requests: number;
    generations: number;
    activeLecturers: number;
    nearLimitLecturers: number;
    overLimitLecturers: number;
    prevTokens: number;
    prevRequests: number;
    tokenDeltaPct: number | null;
    lecturerTokens: number;
    lecturerRequests: number;
    studentTokens: number;
    studentRequests: number;
    activeStudents: number;
  };
  dailySeries: AdminAiDailyPoint[];
  byFeature: AiFeatureUsageItem[];
  byModel: AdminAiModelUsageRow[];
  quotaDefaults: AiQuotaDefaults;
  lecturers: AdminAiLecturerRow[];
  students: AdminAiStudentRow[];
  courses: AdminAiCourseUsageRow[];
}

export const DEFAULT_AI_QUOTA_POLICY: Readonly<AiQuotaDefaults> = {
  monthlyTokenLimit: 250_000,
  monthlyGenerationLimit: 60,
  warningThresholdPct: 80,
};

export const AI_QUOTA_BOUNDS = {
  minTokens: 1_000,
  maxTokens: 50_000_000,
  minGenerations: 1,
  maxGenerations: 10_000,
  minWarningPct: 50,
  maxWarningPct: 95,
} as const;

export const VALID_AI_USAGE_RANGES: readonly AiUsageRange[] = ['today', '7d', '30d', 'month'] as const;

export function parseAiUsageRange(raw: unknown): AiUsageRange {
  if (typeof raw === 'string' && (VALID_AI_USAGE_RANGES as readonly string[]).includes(raw)) {
    return raw as AiUsageRange;
  }
  return 'month';
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeQuotaDefaults(raw: unknown): AiQuotaDefaults {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AI_QUOTA_POLICY };
  }
  const obj = raw as Record<string, unknown>;
  return {
    monthlyTokenLimit: clampInt(
      obj.monthlyTokenLimit,
      AI_QUOTA_BOUNDS.minTokens,
      AI_QUOTA_BOUNDS.maxTokens,
      DEFAULT_AI_QUOTA_POLICY.monthlyTokenLimit
    ),
    monthlyGenerationLimit: clampInt(
      obj.monthlyGenerationLimit,
      AI_QUOTA_BOUNDS.minGenerations,
      AI_QUOTA_BOUNDS.maxGenerations,
      DEFAULT_AI_QUOTA_POLICY.monthlyGenerationLimit
    ),
    warningThresholdPct: clampInt(
      obj.warningThresholdPct,
      AI_QUOTA_BOUNDS.minWarningPct,
      AI_QUOTA_BOUNDS.maxWarningPct,
      DEFAULT_AI_QUOTA_POLICY.warningThresholdPct
    ),
  };
}

export function validateQuotaDefaultsInput(
  raw: unknown
): { ok: true; value: AiQuotaDefaults } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Quota configuration payload is required.' };
  }
  const obj = raw as Record<string, unknown>;
  const monthlyTokenLimit = Number(obj.monthlyTokenLimit);
  const monthlyGenerationLimit = Number(obj.monthlyGenerationLimit);
  const warningThresholdPct = Number(obj.warningThresholdPct);

  if (
    !Number.isInteger(monthlyTokenLimit) ||
    monthlyTokenLimit < AI_QUOTA_BOUNDS.minTokens ||
    monthlyTokenLimit > AI_QUOTA_BOUNDS.maxTokens
  ) {
    return {
      ok: false,
      error: `Monthly token limit must be an integer between ${AI_QUOTA_BOUNDS.minTokens.toLocaleString()} and ${AI_QUOTA_BOUNDS.maxTokens.toLocaleString()}.`,
    };
  }
  if (
    !Number.isInteger(monthlyGenerationLimit) ||
    monthlyGenerationLimit < AI_QUOTA_BOUNDS.minGenerations ||
    monthlyGenerationLimit > AI_QUOTA_BOUNDS.maxGenerations
  ) {
    return {
      ok: false,
      error: `Monthly generation limit must be an integer between ${AI_QUOTA_BOUNDS.minGenerations} and ${AI_QUOTA_BOUNDS.maxGenerations.toLocaleString()}.`,
    };
  }
  if (
    !Number.isInteger(warningThresholdPct) ||
    warningThresholdPct < AI_QUOTA_BOUNDS.minWarningPct ||
    warningThresholdPct > AI_QUOTA_BOUNDS.maxWarningPct
  ) {
    return {
      ok: false,
      error: `Warning threshold must be between ${AI_QUOTA_BOUNDS.minWarningPct}% and ${AI_QUOTA_BOUNDS.maxWarningPct}%.`,
    };
  }
  return {
    ok: true,
    value: {
      monthlyTokenLimit,
      monthlyGenerationLimit,
      warningThresholdPct,
    },
  };
}

export function validateLecturerOverrideInput(
  raw: unknown
):
  | {
      ok: true;
      value: {
        monthlyTokenLimit: number | null;
        monthlyGenerationLimit: number | null;
        note: string | null;
      };
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Override payload is required.' };
  }
  const obj = raw as Record<string, unknown>;

  let monthlyTokenLimit: number | null = null;
  if (obj.monthlyTokenLimit !== null && obj.monthlyTokenLimit !== undefined && obj.monthlyTokenLimit !== '') {
    const val = Number(obj.monthlyTokenLimit);
    if (
      !Number.isInteger(val) ||
      val < AI_QUOTA_BOUNDS.minTokens ||
      val > AI_QUOTA_BOUNDS.maxTokens
    ) {
      return {
        ok: false,
        error: `Custom monthly token limit must be an integer between ${AI_QUOTA_BOUNDS.minTokens.toLocaleString()} and ${AI_QUOTA_BOUNDS.maxTokens.toLocaleString()}.`,
      };
    }
    monthlyTokenLimit = val;
  }

  let monthlyGenerationLimit: number | null = null;
  if (
    obj.monthlyGenerationLimit !== null &&
    obj.monthlyGenerationLimit !== undefined &&
    obj.monthlyGenerationLimit !== ''
  ) {
    const val = Number(obj.monthlyGenerationLimit);
    if (
      !Number.isInteger(val) ||
      val < AI_QUOTA_BOUNDS.minGenerations ||
      val > AI_QUOTA_BOUNDS.maxGenerations
    ) {
      return {
        ok: false,
        error: `Custom monthly generation limit must be an integer between ${AI_QUOTA_BOUNDS.minGenerations} and ${AI_QUOTA_BOUNDS.maxGenerations.toLocaleString()}.`,
      };
    }
    monthlyGenerationLimit = val;
  }

  if (monthlyTokenLimit === null && monthlyGenerationLimit === null) {
    return {
      ok: false,
      error: 'Provide at least one custom monthly limit (tokens or generations), or reset to default.',
    };
  }

  const rawNote = typeof obj.note === 'string' ? obj.note.trim().slice(0, 240) : '';
  return {
    ok: true,
    value: {
      monthlyTokenLimit,
      monthlyGenerationLimit,
      note: rawNote || null,
    },
  };
}

export function computeQuotaStatus(
  used: number,
  limit: number,
  warningThresholdPct: number
): { pct: number; status: AiQuotaWarningStatus } {
  const safeLimit = Math.max(1, limit);
  const safeUsed = Math.max(0, used);
  const pct = Math.round((safeUsed / safeLimit) * 100);
  if (safeUsed >= safeLimit) {
    return { pct, status: 'exceeded' };
  }
  if (pct >= warningThresholdPct) {
    return { pct, status: 'approaching' };
  }
  return { pct, status: 'normal' };
}

export function combineQuotaStatuses(
  a: AiQuotaWarningStatus,
  b: AiQuotaWarningStatus
): AiQuotaWarningStatus {
  if (a === 'exceeded' || b === 'exceeded') return 'exceeded';
  if (a === 'approaching' || b === 'approaching') return 'approaching';
  return 'normal';
}

function toIsoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addUtcDays(d: Date, delta: number): Date {
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  next.setUTCDate(next.getUTCDate() + delta);
  return next;
}

export function getMonthBounds(now = new Date()): {
  monthKey: string;
  startDay: string;
  endDay: string;
  resetsAt: string;
} {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1));
  const nextMonth = new Date(Date.UTC(year, month + 1, 1));
  const end = new Date(Date.UTC(year, month + 1, 0));
  return {
    monthKey: `${year}-${String(month + 1).padStart(2, '0')}`,
    startDay: toIsoDay(start),
    endDay: toIsoDay(end),
    resetsAt: toIsoDay(nextMonth),
  };
}

export function getRangeBounds(
  range: AiUsageRange,
  now = new Date()
): {
  startDay: string;
  endDay: string;
  prevStartDay: string;
  prevEndDay: string;
  days: string[];
} {
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const endDay = toIsoDay(todayUtc);
  let startDate: Date;

  if (range === 'today') {
    startDate = todayUtc;
  } else if (range === '7d') {
    startDate = addUtcDays(todayUtc, -6);
  } else if (range === '30d') {
    startDate = addUtcDays(todayUtc, -29);
  } else {
    startDate = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), 1));
  }

  const days: string[] = [];
  for (let cursor = new Date(startDate); cursor <= todayUtc; cursor = addUtcDays(cursor, 1)) {
    days.push(toIsoDay(cursor));
  }

  const spanDays = Math.max(1, days.length);
  const prevEnd = addUtcDays(startDate, -1);
  const prevStart = addUtcDays(prevEnd, -(spanDays - 1));

  return {
    startDay: toIsoDay(startDate),
    endDay,
    prevStartDay: toIsoDay(prevStart),
    prevEndDay: toIsoDay(prevEnd),
    days,
  };
}

export function normalizeUsageFeatureKey(rawFeature: string): string {
  if (rawFeature.startsWith('student:')) return 'studentAssistant';
  return rawFeature;
}

export function formatCompactTokens(value: number): string {
  const n = Math.max(0, Math.round(value));
  if (n >= 1_000_000) {
    const scaled = n / 1_000_000;
    return `${scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  if (n >= 1_000) {
    const scaled = n / 1_000;
    return `${scaled >= 100 ? Math.round(scaled) : scaled.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(n);
}
