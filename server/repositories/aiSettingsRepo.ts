import { eq, and, sql, asc, gte, lte } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  aiLecturerQuotas,
  aiProviders as aiProvidersTable,
  aiSettings as aiSettingsTable,
  aiUsageDaily,
  courses as coursesTable,
  users,
} from '../db/schema.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../ai/secretCrypto.ts';
import { resolveAiRoute } from '../ai/routingResolver.ts';
import {
  combineQuotaStatuses,
  computeQuotaStatus,
  getMonthBounds,
  getRangeBounds,
  normalizeQuotaDefaults,
  normalizeUsageFeatureKey,
  type AdminAiCourseUsageRow,
  type AdminAiDailyPoint,
  type AdminAiLecturerRow,
  type AdminAiModelUsageRow,
  type AdminAiStudentRow,
  type AdminAiUsageAnalytics,
  type AiFeatureUsageItem,
  type AiLecturerQuotaOverride,
  type AiQuotaDefaults,
  type AiUsageRange,
  type LecturerMonthlyUsageSummary,
} from '../../src/shared/aiUsageQuotas.ts';

export interface CustomProviderConfig {
  id: string;
  name: string;
  kind: 'gemini-builtin' | 'openai-compatible' | 'codex';
  baseUrl?: string;
  model: string;
  apiKeyMasked?: string | null;
  active?: boolean;
}

export interface FeatureModelRouting {
  lecturerAssistant: { providerId: string; model: string };
  studentAssistant: { providerId: string; model: string };
  gradingDraft: { providerId: string; model: string };
  practiceAndQuiz: { providerId: string; model: string };
  rpsAndActivity: { providerId: string; model: string };
}

export interface AIUsageStats {
  totalRequests: number;
  estimatedTokens: number;
  byFeature: Record<string, number>;
}

export interface RedactedAiStatus {
  configured: boolean;
  geminiConfigured: boolean;
  defaultProviderName: string;
  defaultModel: string;
  features: Record<
    keyof FeatureModelRouting,
    { providerName: string; model: string; configured: boolean }
  >;
}

const DEFAULT_PROVIDER: CustomProviderConfig = {
  id: 'builtin-gemini',
  name: 'LARAS Built-In Gemini',
  kind: 'gemini-builtin',
  model: 'gemini-4-hydrogen',
  active: true,
};

const DEFAULT_ROUTING: FeatureModelRouting = {
  lecturerAssistant: { providerId: '', model: '' },
  studentAssistant: { providerId: '', model: '' },
  gradingDraft: { providerId: '', model: '' },
  practiceAndQuiz: { providerId: '', model: '' },
  rpsAndActivity: { providerId: '', model: '' },
};

const DEFAULT_USAGE: AIUsageStats = {
  totalRequests: 0,
  estimatedTokens: 0,
  byFeature: {},
};

function mapProviderRow(p: typeof aiProvidersTable.$inferSelect): CustomProviderConfig {
  return {
    id: p.id,
    name: p.name,
    kind: p.kind as CustomProviderConfig['kind'],
    baseUrl: p.baseUrl ?? undefined,
    model: p.model,
    apiKeyMasked: p.apiKeyHint ?? null,
    active: p.active,
  };
}

export async function getAiSettingsState(options?: string | { includeInactive?: boolean }): Promise<{
  providers: CustomProviderConfig[];
  routing: FeatureModelRouting;
  usage: AIUsageStats;
  defaultProviderId?: string | null;
}> {
  const includeInactive =
    typeof options === 'object' && options !== null && Boolean(options.includeInactive);
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);

  const [providerRows, settingsRows, usageRows] = await Promise.all([
    includeInactive
      ? db.select().from(aiProvidersTable).orderBy(asc(aiProvidersTable.createdAt), asc(aiProvidersTable.id))
      : db
          .select()
          .from(aiProvidersTable)
          .where(eq(aiProvidersTable.active, true))
          .orderBy(asc(aiProvidersTable.createdAt), asc(aiProvidersTable.id)),
    db.select().from(aiSettingsTable).where(eq(aiSettingsTable.id, 'default')).limit(1),
    db
      .select()
      .from(aiUsageDaily)
      .where(
        and(
          eq(aiUsageDaily.day, today),
          sql`${aiUsageDaily.feature} NOT LIKE 'student:%'`,
          sql`${aiUsageDaily.feature} NOT LIKE 'model:%'`
        )
      ),
  ]);

  const providers: CustomProviderConfig[] = [
    DEFAULT_PROVIDER,
    ...providerRows.filter((p) => p.id !== 'builtin-gemini').map(mapProviderRow),
  ];

  const row = settingsRows[0];
  const routing = (row?.routing as FeatureModelRouting | undefined) ?? DEFAULT_ROUTING;
  const usage: AIUsageStats =
    usageRows.length > 0
      ? usageRows.reduce(
          (acc, item) => ({
            totalRequests: acc.totalRequests + item.requests,
            estimatedTokens: acc.estimatedTokens + item.estimatedTokens,
            byFeature: {
              ...acc.byFeature,
              [item.feature]: (acc.byFeature[item.feature] ?? 0) + item.requests,
            },
          }),
          { ...DEFAULT_USAGE, byFeature: {} as Record<string, number> }
        )
      : (row?.usage as AIUsageStats | undefined) ?? DEFAULT_USAGE;

  return { providers, routing, usage, defaultProviderId: row?.defaultProviderId ?? null };
}

export async function findAiProviderById(providerId: string): Promise<CustomProviderConfig | null> {
  if (providerId === 'builtin-gemini') return DEFAULT_PROVIDER;
  const db = getDb();
  const [row] = await db
    .select()
    .from(aiProvidersTable)
    .where(eq(aiProvidersTable.id, providerId))
    .limit(1);
  return row ? mapProviderRow(row) : null;
}

export async function addAiProviderRecord(params: {
  name: string;
  kind: 'openai-compatible' | 'codex';
  baseUrl?: string;
  model: string;
  ownerId: string;
  apiKey?: string;
}): Promise<CustomProviderConfig> {
  const db = getDb();
  const now = new Date();
  const id = `prov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  await db.insert(aiProvidersTable).values({
    id,
    ownerId: params.ownerId,
    name: params.name.trim(),
    kind: params.kind,
    baseUrl: params.baseUrl ?? null,
    model: params.model.trim(),
    encryptedApiKey: params.apiKey ? await encryptSecret(params.apiKey) : null,
    apiKeyHint: params.apiKey ? maskSecret(params.apiKey) : null,
    scope: 'global',
    active: true,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    name: params.name.trim(),
    kind: params.kind,
    baseUrl: params.baseUrl,
    model: params.model.trim(),
    apiKeyMasked: params.apiKey ? maskSecret(params.apiKey) : null,
    active: true,
  };
}

export async function updateAiProviderRecord(
  providerId: string,
  patch: {
    name?: string;
    baseUrl?: string;
    model?: string;
    apiKey?: string;
    active?: boolean;
  }
): Promise<CustomProviderConfig | null> {
  if (providerId === 'builtin-gemini') return null;
  const db = getDb();
  const [existing] = await db
    .select()
    .from(aiProvidersTable)
    .where(eq(aiProvidersTable.id, providerId))
    .limit(1);
  if (!existing) return null;

  const updateSet: Partial<typeof aiProvidersTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (typeof patch.name === 'string' && patch.name.trim()) {
    updateSet.name = patch.name.trim();
  }
  if (patch.baseUrl !== undefined) {
    updateSet.baseUrl = patch.baseUrl || null;
  }
  if (typeof patch.model === 'string' && patch.model.trim()) {
    updateSet.model = patch.model.trim();
  }
  if (typeof patch.active === 'boolean') {
    updateSet.active = patch.active;
  }
  if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
    updateSet.encryptedApiKey = await encryptSecret(patch.apiKey);
    updateSet.apiKeyHint = maskSecret(patch.apiKey);
  }

  const [updated] = await db
    .update(aiProvidersTable)
    .set(updateSet)
    .where(eq(aiProvidersTable.id, providerId))
    .returning();
  return updated ? mapProviderRow(updated) : null;
}

export async function deleteAiProviderRecord(providerId: string): Promise<boolean> {
  if (providerId === 'builtin-gemini') return false;
  const db = getDb();
  return await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(aiProvidersTable)
      .where(eq(aiProvidersTable.id, providerId))
      .returning({ id: aiProvidersTable.id });
    if (deleted.length === 0) return false;

    const [settings] = await tx
      .select()
      .from(aiSettingsTable)
      .where(eq(aiSettingsTable.id, 'default'))
      .limit(1);
    if (settings) {
      const currentRouting = (settings.routing as FeatureModelRouting | undefined) ?? DEFAULT_ROUTING;
      const cleanedRouting: FeatureModelRouting = { ...currentRouting };
      let changed = settings.defaultProviderId === providerId;
      for (const key of Object.keys(cleanedRouting) as Array<keyof FeatureModelRouting>) {
        if (cleanedRouting[key]?.providerId === providerId) {
          cleanedRouting[key] = { providerId: '', model: '' };
          changed = true;
        }
      }
      if (changed) {
        await tx
          .update(aiSettingsTable)
          .set({
            defaultProviderId: settings.defaultProviderId === providerId ? null : settings.defaultProviderId,
            routing: cleanedRouting,
            updatedAt: new Date(),
          })
          .where(eq(aiSettingsTable.id, 'default'));
      }
    }
    return true;
  });
}

export async function getAiProviderSecret(providerId: string, _lecturerId?: string): Promise<string | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(aiProvidersTable)
    .where(and(eq(aiProvidersTable.id, providerId), eq(aiProvidersTable.active, true)))
    .limit(1);
  if (!row?.encryptedApiKey) return null;
  const secret = await decryptSecret(row.encryptedApiKey);
  if (!row.encryptedApiKey.startsWith('v1:')) {
    const encrypted = await encryptSecret(secret);
    await db
      .update(aiProvidersTable)
      .set({ encryptedApiKey: encrypted, apiKeyHint: maskSecret(secret), updatedAt: new Date() })
      .where(eq(aiProvidersTable.id, providerId));
  }
  return secret;
}

export async function updateAiRoutingRecord(
  patch: Partial<FeatureModelRouting>,
  defaultProviderId?: string | null
): Promise<FeatureModelRouting> {
  const db = getDb();
  const current = await getAiSettingsState();
  const nextRouting: FeatureModelRouting = { ...current.routing, ...patch };
  const now = new Date();

  await db
    .insert(aiSettingsTable)
    .values({
      id: 'default',
      routing: nextRouting,
      defaultProviderId: defaultProviderId === undefined ? current.defaultProviderId ?? null : defaultProviderId,
      usage: current.usage,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: aiSettingsTable.id,
      set: {
        routing: nextRouting,
        defaultProviderId: defaultProviderId === undefined ? current.defaultProviderId ?? null : defaultProviderId,
        updatedAt: now,
      },
    });

  return nextRouting;
}

export async function getRedactedAiStatus(): Promise<RedactedAiStatus> {
  const { providers, routing, defaultProviderId } = await getAiSettingsState();
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());

  const isProviderConfigured = (provider: CustomProviderConfig | undefined): boolean => {
    if (!provider || provider.active === false) return false;
    if (provider.kind === 'gemini-builtin') return geminiConfigured;
    if (provider.kind === 'openai-compatible') return Boolean(provider.baseUrl && provider.apiKeyMasked);
    return false;
  };

  const defaultProvider =
    providers.find((p) => p.id === defaultProviderId && p.active !== false && p.kind !== 'codex') ??
    DEFAULT_PROVIDER;

  const featureKeys: Array<keyof FeatureModelRouting> = [
    'lecturerAssistant',
    'studentAssistant',
    'gradingDraft',
    'practiceAndQuiz',
    'rpsAndActivity',
  ];

  const features = {} as RedactedAiStatus['features'];
  for (const key of featureKeys) {
    const choice = resolveAiRoute({
      featureChoice: routing[key],
      providers: providers.map((p) => ({
        id: p.id,
        model: p.model,
        isDefault: p.id === defaultProviderId,
        incompatible: p.kind === 'codex',
      })),
      deploymentDefault: { id: 'builtin-gemini', model: 'gemini-4-hydrogen' },
    });
    if ('error' in choice) {
      features[key] = {
        providerName: DEFAULT_PROVIDER.name,
        model: DEFAULT_PROVIDER.model,
        configured: false,
      };
    } else {
      const resolvedProvider = providers.find((p) => p.id === choice.providerId) ?? DEFAULT_PROVIDER;
      features[key] = {
        providerName: resolvedProvider.name,
        model: choice.model || resolvedProvider.model,
        configured: isProviderConfigured(resolvedProvider),
      };
    }
  }

  return {
    configured: geminiConfigured || providers.some((p) => p.id !== 'builtin-gemini' && isProviderConfigured(p)),
    geminiConfigured,
    defaultProviderName: defaultProvider.name,
    defaultModel: defaultProvider.model,
    features,
  };
}

export async function incrementAiUsageRecord(
  lecturerId: string,
  feature: keyof FeatureModelRouting,
  promptLen: number,
  outputLen: number,
  countRequest = true,
  actualTokens?: number,
  meta?: {
    providerId?: string;
    model?: string;
    studentId?: string;
    courseId?: string;
  }
): Promise<void> {
  const db = getDb();
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const id = `${lecturerId}:${feature}:${day}`;
  const tokensToAdd =
    typeof actualTokens === 'number' && Number.isFinite(actualTokens) && actualTokens > 0
      ? Math.round(actualTokens)
      : Math.max(0, Math.round((promptLen + outputLen) / 3.5));
  const reqDelta = countRequest ? 1 : 0;

  await db
    .insert(aiUsageDaily)
    .values({
      id,
      lecturerId,
      feature,
      day,
      requests: reqDelta,
      estimatedTokens: tokensToAdd,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [aiUsageDaily.lecturerId, aiUsageDaily.feature, aiUsageDaily.day],
      set: {
        requests: sql`${aiUsageDaily.requests} + ${reqDelta}`,
        estimatedTokens: sql`${aiUsageDaily.estimatedTokens} + ${tokensToAdd}`,
        updatedAt: now,
      },
    });

  // Attribute student token usage onto their student:<courseId> daily row (requests already incremented by reserveStudentAiMessage)
  if (meta?.studentId && meta?.courseId && tokensToAdd > 0) {
    const studentFeature = `student:${meta.courseId}`;
    const studentRowId = `${meta.studentId}:${studentFeature}:${day}`;
    await db
      .insert(aiUsageDaily)
      .values({
        id: studentRowId,
        lecturerId: meta.studentId,
        feature: studentFeature,
        day,
        requests: 0,
        estimatedTokens: tokensToAdd,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [aiUsageDaily.lecturerId, aiUsageDaily.feature, aiUsageDaily.day],
        set: {
          estimatedTokens: sql`${aiUsageDaily.estimatedTokens} + ${tokensToAdd}`,
          updatedAt: now,
        },
      });
  }

  // Record provider/model rollup row (excluded from total/lecturer/student sums to prevent double counting)
  if (meta?.providerId && meta?.model) {
    const modelFeature = `model:${meta.providerId}|${meta.model}`;
    const modelRowId = `model_rollup:${modelFeature}:${day}`;
    await db
      .insert(aiUsageDaily)
      .values({
        id: modelRowId,
        lecturerId: 'model_rollup',
        feature: modelFeature,
        day,
        requests: reqDelta,
        estimatedTokens: tokensToAdd,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [aiUsageDaily.lecturerId, aiUsageDaily.feature, aiUsageDaily.day],
        set: {
          requests: sql`${aiUsageDaily.requests} + ${reqDelta}`,
          estimatedTokens: sql`${aiUsageDaily.estimatedTokens} + ${tokensToAdd}`,
          updatedAt: now,
        },
      });
  }
}

export async function incrementActivityGenerationRecord(
  lecturerId: string,
  count = 1
): Promise<void> {
  const safeCount = Math.max(1, Math.round(count));
  const db = getDb();
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const feature = 'activityGeneration';
  const id = `${lecturerId}:${feature}:${day}`;
  await db
    .insert(aiUsageDaily)
    .values({
      id,
      lecturerId,
      feature,
      day,
      requests: safeCount,
      estimatedTokens: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [aiUsageDaily.lecturerId, aiUsageDaily.feature, aiUsageDaily.day],
      set: {
        requests: sql`${aiUsageDaily.requests} + ${safeCount}`,
        updatedAt: now,
      },
    });
}

export async function getAiQuotaDefaults(): Promise<AiQuotaDefaults> {
  const db = getDb();
  const [row] = await db
    .select({ quotaDefaults: aiSettingsTable.quotaDefaults })
    .from(aiSettingsTable)
    .where(eq(aiSettingsTable.id, 'default'))
    .limit(1);
  return normalizeQuotaDefaults(row?.quotaDefaults);
}

export async function updateAiQuotaDefaults(
  defaults: AiQuotaDefaults
): Promise<AiQuotaDefaults> {
  const db = getDb();
  const now = new Date();
  const normalized = normalizeQuotaDefaults(defaults);
  const [existing] = await db
    .select()
    .from(aiSettingsTable)
    .where(eq(aiSettingsTable.id, 'default'))
    .limit(1);

  if (!existing) {
    await db.insert(aiSettingsTable).values({
      id: 'default',
      defaultProviderId: null,
      routing: DEFAULT_ROUTING,
      usage: DEFAULT_USAGE,
      quotaDefaults: normalized,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    await db
      .update(aiSettingsTable)
      .set({
        quotaDefaults: normalized,
        updatedAt: now,
      })
      .where(eq(aiSettingsTable.id, 'default'));
  }
  return normalized;
}

export async function upsertLecturerQuotaOverride(params: {
  lecturerId: string;
  monthlyTokenLimit: number | null;
  monthlyGenerationLimit: number | null;
  note: string | null;
  updatedBy: string;
}): Promise<AiLecturerQuotaOverride> {
  const db = getDb();
  const now = new Date();
  await db
    .insert(aiLecturerQuotas)
    .values({
      lecturerId: params.lecturerId,
      monthlyTokenLimit: params.monthlyTokenLimit,
      monthlyGenerationLimit: params.monthlyGenerationLimit,
      note: params.note,
      updatedBy: params.updatedBy,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [aiLecturerQuotas.lecturerId],
      set: {
        monthlyTokenLimit: params.monthlyTokenLimit,
        monthlyGenerationLimit: params.monthlyGenerationLimit,
        note: params.note,
        updatedBy: params.updatedBy,
        updatedAt: now,
      },
    });

  return {
    lecturerId: params.lecturerId,
    monthlyTokenLimit: params.monthlyTokenLimit,
    monthlyGenerationLimit: params.monthlyGenerationLimit,
    note: params.note,
    updatedBy: params.updatedBy,
    updatedAt: now.toISOString(),
  };
}

export async function deleteLecturerQuotaOverride(lecturerId: string): Promise<void> {
  const db = getDb();
  await db
    .delete(aiLecturerQuotas)
    .where(eq(aiLecturerQuotas.lecturerId, lecturerId));
}

export async function getLecturerMonthlyUsageSummary(
  lecturerId: string,
  now = new Date()
): Promise<LecturerMonthlyUsageSummary> {
  const db = getDb();
  const month = getMonthBounds(now);

  const [quotaDefaults, overrideRows, usageRows] = await Promise.all([
    getAiQuotaDefaults(),
    db
      .select()
      .from(aiLecturerQuotas)
      .where(eq(aiLecturerQuotas.lecturerId, lecturerId))
      .limit(1),
    db
      .select()
      .from(aiUsageDaily)
      .where(
        and(
          eq(aiUsageDaily.lecturerId, lecturerId),
          gte(aiUsageDaily.day, month.startDay),
          lte(aiUsageDaily.day, month.endDay),
          sql`${aiUsageDaily.feature} NOT LIKE 'student:%'`
        )
      ),
  ]);

  const override = overrideRows[0];
  const tokenLimit = override?.monthlyTokenLimit ?? quotaDefaults.monthlyTokenLimit;
  const generationLimit =
    override?.monthlyGenerationLimit ?? quotaDefaults.monthlyGenerationLimit;
  const hasCustomOverride = Boolean(
    override && (override.monthlyTokenLimit !== null || override.monthlyGenerationLimit !== null)
  );

  let tokensUsed = 0;
  let generationsUsed = 0;
  let requestsThisMonth = 0;
  const featureMap = new Map<string, { tokens: number; requests: number }>();

  for (const row of usageRows) {
    tokensUsed += row.estimatedTokens;
    if (row.feature === 'activityGeneration') {
      generationsUsed += row.requests;
      continue;
    }
    if (row.feature === 'rpsAndActivity') {
      generationsUsed += row.requests;
    }
    requestsThisMonth += row.requests;
    const key = normalizeUsageFeatureKey(row.feature);
    const prev = featureMap.get(key) ?? { tokens: 0, requests: 0 };
    featureMap.set(key, {
      tokens: prev.tokens + row.estimatedTokens,
      requests: prev.requests + row.requests,
    });
  }

  const byFeature: AiFeatureUsageItem[] = Array.from(featureMap.entries())
    .map(([feature, stats]) => ({
      feature,
      tokens: stats.tokens,
      requests: stats.requests,
      sharePct: tokensUsed > 0 ? Math.round((stats.tokens / tokensUsed) * 100) : 0,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests);

  const tokenEval = computeQuotaStatus(tokensUsed, tokenLimit, quotaDefaults.warningThresholdPct);
  const genEval = computeQuotaStatus(
    generationsUsed,
    generationLimit,
    quotaDefaults.warningThresholdPct
  );

  return {
    monthKey: month.monthKey,
    resetsAt: month.resetsAt,
    tokensUsed,
    tokenLimit,
    tokenPct: tokenEval.pct,
    generationsUsed,
    generationLimit,
    generationPct: genEval.pct,
    requestsThisMonth,
    warningThresholdPct: quotaDefaults.warningThresholdPct,
    tokenStatus: tokenEval.status,
    generationStatus: genEval.status,
    status: combineQuotaStatuses(tokenEval.status, genEval.status),
    hasCustomOverride,
    overrideNote: override?.note ?? null,
    byFeature,
  };
}

export async function getAdminAiUsageAnalytics(
  range: AiUsageRange,
  now = new Date()
): Promise<AdminAiUsageAnalytics> {
  const db = getDb();
  const rangeBounds = getRangeBounds(range, now);
  const monthBounds = getMonthBounds(now);

  const queryMinDay =
    rangeBounds.prevStartDay < monthBounds.startDay
      ? rangeBounds.prevStartDay
      : monthBounds.startDay;
  const queryMaxDay =
    rangeBounds.endDay > monthBounds.endDay ? rangeBounds.endDay : monthBounds.endDay;

  const [
    quotaDefaults,
    allProviderRows,
    lecturerUsers,
    studentUsers,
    courseRows,
    overrideRows,
    allUsageRows,
  ] = await Promise.all([
    getAiQuotaDefaults(),
    db
      .select({
        id: aiProvidersTable.id,
        name: aiProvidersTable.name,
        active: aiProvidersTable.active,
      })
      .from(aiProvidersTable),
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        initials: users.initials,
      })
      .from(users)
      .where(eq(users.role, 'dosen'))
      .orderBy(asc(users.name)),
    db
      .select({
        id: users.id,
        name: users.name,
        nim: users.nim,
        email: users.email,
        initials: users.initials,
      })
      .from(users)
      .where(eq(users.role, 'mahasiswa'))
      .orderBy(asc(users.name)),
    db
      .select({
        id: coursesTable.id,
        code: coursesTable.code,
        title: coursesTable.title,
        instructor: coursesTable.instructor,
      })
      .from(coursesTable),
    db.select().from(aiLecturerQuotas),
    db
      .select()
      .from(aiUsageDaily)
      .where(and(gte(aiUsageDaily.day, queryMinDay), lte(aiUsageDaily.day, queryMaxDay))),
  ]);

  const activeProviders = allProviderRows.filter((p) => p.active);
  const providerNameMap = new Map<string, string>([
    ['builtin-gemini', DEFAULT_PROVIDER.name],
    ...allProviderRows.map((p): [string, string] => [p.id, p.name]),
  ]);
  const courseMap = new Map(courseRows.map((c) => [c.id, c]));
  const studentMap = new Map(studentUsers.map((s) => [s.id, s]));
  const overrideMap = new Map(overrideRows.map((o) => [o.lecturerId, o]));
  const dailyMap = new Map<string, AdminAiDailyPoint>();
  for (const day of rangeBounds.days) {
    dailyMap.set(day, { day, tokens: 0, requests: 0, generations: 0 });
  }

  let totalTokens = 0;
  let totalRequests = 0;
  let totalGenerations = 0;
  let prevTokens = 0;
  let prevRequests = 0;
  let lecturerTokens = 0;
  let lecturerRequests = 0;
  let studentTokens = 0;
  let studentRequests = 0;

  const featureTotals = new Map<string, { tokens: number; requests: number }>();
  const modelTotals = new Map<string, { providerId: string; model: string; tokens: number; requests: number }>();

  interface LecturerAccumulator {
    rangeTokens: number;
    rangeRequests: number;
    rangeGenerations: number;
    monthlyTokens: number;
    monthlyGenerations: number;
    featureTokens: Map<string, number>;
    lastActiveDay: string | null;
  }

  interface StudentAccumulator {
    rangeTokens: number;
    rangeRequests: number;
    monthlyTokens: number;
    monthlyRequests: number;
    byCourse: Map<string, { requests: number; tokens: number }>;
    lastActiveDay: string | null;
  }

  interface CourseAccumulator {
    studentRequests: number;
    studentTokens: number;
    studentIds: Set<string>;
    lastActiveDay: string | null;
  }

  const lecStats = new Map<string, LecturerAccumulator>();
  const getAcc = (id: string): LecturerAccumulator => {
    let acc = lecStats.get(id);
    if (!acc) {
      acc = {
        rangeTokens: 0,
        rangeRequests: 0,
        rangeGenerations: 0,
        monthlyTokens: 0,
        monthlyGenerations: 0,
        featureTokens: new Map<string, number>(),
        lastActiveDay: null,
      };
      lecStats.set(id, acc);
    }
    return acc;
  };

  const stuStats = new Map<string, StudentAccumulator>();
  const getStuAcc = (id: string): StudentAccumulator => {
    let acc = stuStats.get(id);
    if (!acc) {
      acc = {
        rangeTokens: 0,
        rangeRequests: 0,
        monthlyTokens: 0,
        monthlyRequests: 0,
        byCourse: new Map<string, { requests: number; tokens: number }>(),
        lastActiveDay: null,
      };
      stuStats.set(id, acc);
    }
    return acc;
  };

  const courseStats = new Map<string, CourseAccumulator>();
  const getCourseAcc = (id: string): CourseAccumulator => {
    let acc = courseStats.get(id);
    if (!acc) {
      acc = {
        studentRequests: 0,
        studentTokens: 0,
        studentIds: new Set<string>(),
        lastActiveDay: null,
      };
      courseStats.set(id, acc);
    }
    return acc;
  };

  const lecturerIdSet = new Set(lecturerUsers.map((u) => u.id));

  for (const row of allUsageRows) {
    const isModelRollupRow = row.feature.startsWith('model:');
    const isStudentRow = row.feature.startsWith('student:');
    const isActivityGenRow = row.feature === 'activityGeneration';
    const isRpsActivityRow = row.feature === 'rpsAndActivity';
    const inRange = row.day >= rangeBounds.startDay && row.day <= rangeBounds.endDay;
    const inPrev = row.day >= rangeBounds.prevStartDay && row.day <= rangeBounds.prevEndDay;
    const inMonth = row.day >= monthBounds.startDay && row.day <= monthBounds.endDay;

    if (isModelRollupRow) {
      if (inRange) {
        const raw = row.feature.slice('model:'.length);
        const sep = raw.indexOf('|');
        const providerId = sep >= 0 ? raw.slice(0, sep) : 'unknown';
        const model = sep >= 0 ? raw.slice(sep + 1) : raw;
        const key = `${providerId}|${model}`;
        const prevM = modelTotals.get(key) ?? { providerId, model, tokens: 0, requests: 0 };
        modelTotals.set(key, {
          providerId,
          model,
          tokens: prevM.tokens + row.estimatedTokens,
          requests: prevM.requests + row.requests,
        });
      }
      continue;
    }

    if (inRange) {
      totalTokens += row.estimatedTokens;
      if (isActivityGenRow) {
        totalGenerations += row.requests;
      } else {
        totalRequests += row.requests;
        if (isRpsActivityRow) totalGenerations += row.requests;
        const fKey = normalizeUsageFeatureKey(row.feature);
        const prevF = featureTotals.get(fKey) ?? { tokens: 0, requests: 0 };
        featureTotals.set(fKey, {
          tokens: prevF.tokens + row.estimatedTokens,
          requests: prevF.requests + row.requests,
        });
      }

      if (isStudentRow) {
        studentTokens += row.estimatedTokens;
        studentRequests += row.requests;
      } else {
        lecturerTokens += row.estimatedTokens;
        if (!isActivityGenRow) lecturerRequests += row.requests;
      }

      const dayPoint = dailyMap.get(row.day);
      if (dayPoint) {
        dayPoint.tokens += row.estimatedTokens;
        if (isActivityGenRow) {
          dayPoint.generations += row.requests;
        } else {
          dayPoint.requests += row.requests;
          if (isRpsActivityRow) dayPoint.generations += row.requests;
        }
      }
    } else if (inPrev) {
      prevTokens += row.estimatedTokens;
      if (!isActivityGenRow) {
        prevRequests += row.requests;
      }
    }

    // Per-student and per-course attribution for student:<courseId> rows
    if (isStudentRow) {
      const courseId = row.feature.slice('student:'.length);
      const stuAcc = getStuAcc(row.lecturerId);
      if (inRange) {
        stuAcc.rangeTokens += row.estimatedTokens;
        stuAcc.rangeRequests += row.requests;
        const prevC = stuAcc.byCourse.get(courseId) ?? { requests: 0, tokens: 0 };
        stuAcc.byCourse.set(courseId, {
          requests: prevC.requests + row.requests,
          tokens: prevC.tokens + row.estimatedTokens,
        });

        const cAcc = getCourseAcc(courseId);
        cAcc.studentRequests += row.requests;
        cAcc.studentTokens += row.estimatedTokens;
        if (row.requests > 0 || row.estimatedTokens > 0) {
          cAcc.studentIds.add(row.lecturerId);
          if (!cAcc.lastActiveDay || row.day > cAcc.lastActiveDay) {
            cAcc.lastActiveDay = row.day;
          }
        }
      }
      if (inMonth) {
        stuAcc.monthlyTokens += row.estimatedTokens;
        stuAcc.monthlyRequests += row.requests;
      }
      if (
        (row.estimatedTokens > 0 || row.requests > 0) &&
        (!stuAcc.lastActiveDay || row.day > stuAcc.lastActiveDay)
      ) {
        stuAcc.lastActiveDay = row.day;
      }
      continue;
    }

    // Per-lecturer attribution (exclude student:* rows and system placeholder)
    if (row.lecturerId !== 'system' && lecturerIdSet.has(row.lecturerId)) {
      const acc = getAcc(row.lecturerId);
      if (inRange) {
        acc.rangeTokens += row.estimatedTokens;
        if (isActivityGenRow) {
          acc.rangeGenerations += row.requests;
        } else {
          acc.rangeRequests += row.requests;
          if (isRpsActivityRow) acc.rangeGenerations += row.requests;
          const fKey = normalizeUsageFeatureKey(row.feature);
          acc.featureTokens.set(
            fKey,
            (acc.featureTokens.get(fKey) ?? 0) + (row.estimatedTokens || row.requests)
          );
        }
      }
      if (inMonth) {
        acc.monthlyTokens += row.estimatedTokens;
        if (isActivityGenRow || isRpsActivityRow) {
          acc.monthlyGenerations += row.requests;
        }
      }
      if (
        (row.estimatedTokens > 0 || row.requests > 0) &&
        (!acc.lastActiveDay || row.day > acc.lastActiveDay)
      ) {
        acc.lastActiveDay = row.day;
      }
    }
  }

  const dailySeries = rangeBounds.days.map((d) => dailyMap.get(d)!);
  const byFeature: AiFeatureUsageItem[] = Array.from(featureTotals.entries())
    .map(([feature, stats]) => ({
      feature,
      tokens: stats.tokens,
      requests: stats.requests,
      sharePct: totalTokens > 0 ? Math.round((stats.tokens / totalTokens) * 100) : 0,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests);

  const modelTotalTokens = Array.from(modelTotals.values()).reduce((s, m) => s + m.tokens, 0);
  const modelTotalReqs = Array.from(modelTotals.values()).reduce((s, m) => s + m.requests, 0);
  const byModel: AdminAiModelUsageRow[] = Array.from(modelTotals.values())
    .map((m) => ({
      providerId: m.providerId,
      providerName: providerNameMap.get(m.providerId) ?? m.providerId,
      model: m.model,
      tokens: m.tokens,
      requests: m.requests,
      sharePct:
        modelTotalTokens > 0
          ? Math.round((m.tokens / modelTotalTokens) * 100)
          : modelTotalReqs > 0
            ? Math.round((m.requests / modelTotalReqs) * 100)
            : 0,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests);

  let activeLecturers = 0;
  let nearLimitLecturers = 0;
  let overLimitLecturers = 0;

  const lecturers: AdminAiLecturerRow[] = lecturerUsers
    .map((u) => {
      const acc = lecStats.get(u.id);
      const override = overrideMap.get(u.id);
      const tokenLimit = override?.monthlyTokenLimit ?? quotaDefaults.monthlyTokenLimit;
      const generationLimit =
        override?.monthlyGenerationLimit ?? quotaDefaults.monthlyGenerationLimit;
      const hasCustomOverride = Boolean(
        override &&
          (override.monthlyTokenLimit !== null || override.monthlyGenerationLimit !== null)
      );

      const rangeTokens = acc?.rangeTokens ?? 0;
      const rangeRequests = acc?.rangeRequests ?? 0;
      const rangeGenerations = acc?.rangeGenerations ?? 0;
      const monthlyTokens = acc?.monthlyTokens ?? 0;
      const monthlyGenerations = acc?.monthlyGenerations ?? 0;

      if (rangeTokens > 0 || rangeRequests > 0 || rangeGenerations > 0) {
        activeLecturers += 1;
      }

      const tokenEval = computeQuotaStatus(
        monthlyTokens,
        tokenLimit,
        quotaDefaults.warningThresholdPct
      );
      const genEval = computeQuotaStatus(
        monthlyGenerations,
        generationLimit,
        quotaDefaults.warningThresholdPct
      );
      const status = combineQuotaStatuses(tokenEval.status, genEval.status);
      if (status === 'exceeded') overLimitLecturers += 1;
      else if (status === 'approaching') nearLimitLecturers += 1;

      let topFeature: string | null = null;
      if (acc && acc.featureTokens.size > 0) {
        let bestWeight = -1;
        for (const [feat, weight] of acc.featureTokens.entries()) {
          if (weight > bestWeight) {
            bestWeight = weight;
            topFeature = feat;
          }
        }
      }

      return {
        lecturerId: u.id,
        name: u.name,
        email: u.email,
        initials: u.initials,
        rangeTokens,
        rangeRequests,
        rangeGenerations,
        monthlyTokens,
        tokenLimit,
        tokenPct: tokenEval.pct,
        monthlyGenerations,
        generationLimit,
        generationPct: genEval.pct,
        status,
        hasCustomOverride,
        overrideTokenLimit: override?.monthlyTokenLimit ?? null,
        overrideGenerationLimit: override?.monthlyGenerationLimit ?? null,
        overrideNote: override?.note ?? null,
        topFeature,
        lastActiveDay: acc?.lastActiveDay ?? null,
      };
    })
    .sort(
      (a, b) =>
        b.monthlyTokens - a.monthlyTokens ||
        b.rangeTokens - a.rangeTokens ||
        a.name.localeCompare(b.name)
    );

  let activeStudents = 0;
  const students: AdminAiStudentRow[] = Array.from(stuStats.entries())
    .map(([studentId, acc]) => {
      const u = studentMap.get(studentId);
      if (acc.rangeRequests > 0 || acc.rangeTokens > 0) {
        activeStudents += 1;
      }
      const coursesUsed = Array.from(acc.byCourse.entries())
        .map(([courseId, stats]) => ({
          courseId,
          courseCode: courseMap.get(courseId)?.code ?? courseId,
          requests: stats.requests,
          tokens: stats.tokens,
        }))
        .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests);

      return {
        studentId,
        name: u?.name ?? studentId,
        nim: u?.nim ?? null,
        email: u?.email ?? '',
        initials: u?.initials ?? 'ST',
        rangeTokens: acc.rangeTokens,
        rangeRequests: acc.rangeRequests,
        monthlyTokens: acc.monthlyTokens,
        monthlyRequests: acc.monthlyRequests,
        coursesUsed,
        lastActiveDay: acc.lastActiveDay,
      };
    })
    .sort(
      (a, b) =>
        b.rangeTokens - a.rangeTokens ||
        b.rangeRequests - a.rangeRequests ||
        b.monthlyTokens - a.monthlyTokens ||
        a.name.localeCompare(b.name)
    );

  const courses: AdminAiCourseUsageRow[] = Array.from(courseStats.entries())
    .map(([courseId, acc]) => {
      const c = courseMap.get(courseId);
      return {
        courseId,
        code: c?.code ?? courseId,
        title: c?.title ?? courseId,
        lecturerName: c?.instructor ?? '—',
        studentRequests: acc.studentRequests,
        studentTokens: acc.studentTokens,
        uniqueStudents: acc.studentIds.size,
        lastActiveDay: acc.lastActiveDay,
      };
    })
    .sort(
      (a, b) =>
        b.studentTokens - a.studentTokens ||
        b.studentRequests - a.studentRequests ||
        a.code.localeCompare(b.code)
    );

  const tokenDeltaPct =
    prevTokens > 0 ? Math.round(((totalTokens - prevTokens) / prevTokens) * 100) : null;

  const activeProviderCount =
    (Boolean(process.env.GEMINI_API_KEY) ? 1 : 0) +
    activeProviders.filter((p) => p.id !== 'builtin-gemini').length;

  return {
    range,
    startDay: rangeBounds.startDay,
    endDay: rangeBounds.endDay,
    monthKey: monthBounds.monthKey,
    resetsAt: monthBounds.resetsAt,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    activeProviderCount,
    totals: {
      tokens: totalTokens,
      requests: totalRequests,
      generations: totalGenerations,
      activeLecturers,
      nearLimitLecturers,
      overLimitLecturers,
      prevTokens,
      prevRequests,
      tokenDeltaPct,
      lecturerTokens,
      lecturerRequests,
      studentTokens,
      studentRequests,
      activeStudents,
    },
    dailySeries,
    byFeature,
    byModel,
    quotaDefaults,
    lecturers,
    students,
    courses,
  };
}

export async function reserveStudentAiMessage(studentId: string, courseId: string, limit: number): Promise<number | null> {
  if (!Number.isFinite(limit) || limit < 1) return null;
  const db = getDb();
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const feature = `student:${courseId}`;
  const id = `${studentId}:${feature}:${day}`;
  const rows = await db.insert(aiUsageDaily).values({
    id, lecturerId: studentId, feature, day, requests: 1, estimatedTokens: 0, createdAt: now, updatedAt: now,
  }).onConflictDoUpdate({
    target: [aiUsageDaily.lecturerId, aiUsageDaily.feature, aiUsageDaily.day],
    set: { requests: sql`${aiUsageDaily.requests} + 1`, updatedAt: now },
    where: sql`${aiUsageDaily.requests} < ${limit}`,
  }).returning({ requests: aiUsageDaily.requests });
  return rows[0]?.requests ?? null;
}

export async function getStudentAiUsageToday(studentId: string, courseId: string): Promise<number> {
  const db = getDb();
  const day = new Date().toISOString().slice(0, 10);
  const [row] = await db.select({ requests: aiUsageDaily.requests }).from(aiUsageDaily).where(and(
    eq(aiUsageDaily.lecturerId, studentId), eq(aiUsageDaily.feature, `student:${courseId}`), eq(aiUsageDaily.day, day),
  )).limit(1);
  return row?.requests ?? 0;
}
