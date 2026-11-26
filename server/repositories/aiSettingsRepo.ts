import { eq, and, sql, asc } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { aiProviders as aiProvidersTable, aiSettings as aiSettingsTable, aiUsageDaily } from '../db/schema.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../ai/secretCrypto.ts';
import { resolveAiRoute } from '../ai/routingResolver.ts';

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
      .where(and(eq(aiUsageDaily.day, today), sql`${aiUsageDaily.feature} NOT LIKE 'student:%'`)),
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
  countRequest = true
): Promise<void> {
  const db = getDb();
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const id = `${lecturerId}:${feature}:${day}`;
  await db.insert(aiUsageDaily)
    .values({
      id,
      lecturerId,
      feature,
      day,
      requests: countRequest ? 1 : 0,
      estimatedTokens: Math.round((promptLen + outputLen) / 3.5),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [aiUsageDaily.lecturerId, aiUsageDaily.feature, aiUsageDaily.day],
      set: {
        requests: sql`${aiUsageDaily.requests} + ${countRequest ? 1 : 0}`,
        estimatedTokens: sql`${aiUsageDaily.estimatedTokens} + ${Math.round((promptLen + outputLen) / 3.5)}`,
        updatedAt: now,
      },
    });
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
