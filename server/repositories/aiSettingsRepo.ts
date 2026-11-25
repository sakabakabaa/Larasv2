import { eq } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { aiProviders as aiProvidersTable, aiSettings as aiSettingsTable } from '../db/schema.ts';

export interface CustomProviderConfig {
  id: string;
  name: string;
  kind: 'gemini-builtin' | 'openai-compatible' | 'codex';
  baseUrl?: string;
  model: string;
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

const DEFAULT_PROVIDER: CustomProviderConfig = {
  id: 'builtin-gemini',
  name: 'LARAS Built-In Gemini',
  kind: 'gemini-builtin',
  model: 'gemini-4-hydrogen',
};

const DEFAULT_ROUTING: FeatureModelRouting = {
  lecturerAssistant: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  studentAssistant: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  gradingDraft: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  practiceAndQuiz: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  rpsAndActivity: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
};

const DEFAULT_USAGE: AIUsageStats = {
  totalRequests: 0,
  estimatedTokens: 0,
  byFeature: {},
};

export async function getAiSettingsState(): Promise<{
  providers: CustomProviderConfig[];
  routing: FeatureModelRouting;
  usage: AIUsageStats;
}> {
  const db = getDb();
  const [providerRows, settingsRows] = await Promise.all([
    db.select().from(aiProvidersTable),
    db.select().from(aiSettingsTable).where(eq(aiSettingsTable.id, 'default')).limit(1),
  ]);

  const providers: CustomProviderConfig[] =
    providerRows.length > 0
      ? providerRows.map((p) => ({
          id: p.id,
          name: p.name,
          kind: p.kind as CustomProviderConfig['kind'],
          baseUrl: p.baseUrl ?? undefined,
          model: p.model,
        }))
      : [DEFAULT_PROVIDER];

  const row = settingsRows[0];
  const routing = (row?.routing as FeatureModelRouting | undefined) ?? DEFAULT_ROUTING;
  const usage = (row?.usage as AIUsageStats | undefined) ?? DEFAULT_USAGE;

  return { providers, routing, usage };
}

export async function addAiProviderRecord(params: {
  name: string;
  kind: 'openai-compatible' | 'codex';
  baseUrl?: string;
  model: string;
}): Promise<CustomProviderConfig> {
  const db = getDb();
  const now = new Date();
  const id = `prov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  await db.insert(aiProvidersTable).values({
    id,
    name: params.name.trim(),
    kind: params.kind,
    baseUrl: params.baseUrl ?? null,
    model: params.model.trim(),
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    name: params.name.trim(),
    kind: params.kind,
    baseUrl: params.baseUrl,
    model: params.model.trim(),
  };
}

export async function updateAiRoutingRecord(
  patch: Partial<FeatureModelRouting>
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
      usage: current.usage,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: aiSettingsTable.id,
      set: { routing: nextRouting, updatedAt: now },
    });

  return nextRouting;
}

export async function incrementAiUsageRecord(
  feature: keyof FeatureModelRouting,
  promptLen: number,
  outputLen: number
): Promise<void> {
  const db = getDb();
  const current = await getAiSettingsState();
  const nextUsage: AIUsageStats = {
    totalRequests: current.usage.totalRequests + 1,
    estimatedTokens: current.usage.estimatedTokens + Math.round((promptLen + outputLen) / 3.5),
    byFeature: {
      ...current.usage.byFeature,
      [feature]: (current.usage.byFeature[feature] ?? 0) + 1,
    },
  };
  const now = new Date();
  await db
    .insert(aiSettingsTable)
    .values({
      id: 'default',
      routing: current.routing,
      usage: nextUsage,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: aiSettingsTable.id,
      set: { usage: nextUsage, updatedAt: now },
    });
}
