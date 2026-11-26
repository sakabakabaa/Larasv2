import { eq, and, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { aiProviders as aiProvidersTable, aiSettings as aiSettingsTable, aiUsageDaily } from '../db/schema.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../ai/secretCrypto.ts';

export interface CustomProviderConfig {
  id: string;
  name: string;
  kind: 'gemini-builtin' | 'openai-compatible' | 'codex';
  baseUrl?: string;
  model: string;
  apiKeyMasked?: string | null;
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

export async function getAiSettingsState(lecturerId?: string): Promise<{
  providers: CustomProviderConfig[];
  routing: FeatureModelRouting;
  usage: AIUsageStats;
  defaultProviderId?: string | null;
}> {
  const db = getDb();
  const [providerRows, settingsRows] = await Promise.all([
    lecturerId
      ? db.select().from(aiProvidersTable).where(eq(aiProvidersTable.ownerId, lecturerId))
      : db.select().from(aiProvidersTable),
    db.select().from(aiSettingsTable).where(eq(aiSettingsTable.id, lecturerId ?? 'default')).limit(1),
  ]);

  const providers: CustomProviderConfig[] = [
    DEFAULT_PROVIDER,
    ...providerRows
      .filter((p) => p.id !== 'builtin-gemini')
      .map((p) => ({
        id: p.id,
        name: p.name,
        kind: p.kind as CustomProviderConfig['kind'],
        baseUrl: p.baseUrl ?? undefined,
        model: p.model,
        apiKeyMasked: p.apiKeyHint ?? null,
      })),
  ];

  const row = settingsRows[0];
  const routing = (row?.routing as FeatureModelRouting | undefined) ?? DEFAULT_ROUTING;
  const usageRows = lecturerId
    ? await db.select().from(aiUsageDaily).where(and(eq(aiUsageDaily.lecturerId, lecturerId), eq(aiUsageDaily.day, new Date().toISOString().slice(0, 10))))
    : [];
  const usage: AIUsageStats = lecturerId
    ? usageRows.reduce((acc, item) => ({
        totalRequests: acc.totalRequests + item.requests,
        estimatedTokens: acc.estimatedTokens + item.estimatedTokens,
        byFeature: { ...acc.byFeature, [item.feature]: item.requests },
      }), { ...DEFAULT_USAGE, byFeature: {} })
    : (row?.usage as AIUsageStats | undefined) ?? DEFAULT_USAGE;

  return { providers, routing, usage, defaultProviderId: row?.defaultProviderId ?? null };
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
  };
}

export async function getAiProviderSecret(providerId: string, lecturerId?: string): Promise<string | null> {
  const db = getDb();
  const conditions = lecturerId
    ? and(eq(aiProvidersTable.id, providerId), eq(aiProvidersTable.ownerId, lecturerId))
    : eq(aiProvidersTable.id, providerId);
  const [row] = await db.select().from(aiProvidersTable).where(conditions).limit(1);
  if (!row?.encryptedApiKey) return null;
  const secret = await decryptSecret(row.encryptedApiKey);
  if (!row.encryptedApiKey.startsWith('v1:')) {
    const encrypted = await encryptSecret(secret);
    await db.update(aiProvidersTable).set({ encryptedApiKey: encrypted, apiKeyHint: maskSecret(secret), updatedAt: new Date() }).where(eq(aiProvidersTable.id, providerId));
  }
  return secret;
}

export async function updateAiRoutingRecord(
  patch: Partial<FeatureModelRouting>,
  lecturerId?: string,
  defaultProviderId?: string | null
): Promise<FeatureModelRouting> {
  const db = getDb();
  const current = await getAiSettingsState(lecturerId);
  const id = lecturerId ?? 'default';
  const nextRouting: FeatureModelRouting = { ...current.routing, ...patch };
  const now = new Date();

  await db
    .insert(aiSettingsTable)
    .values({
      id,
      routing: nextRouting,
      defaultProviderId: defaultProviderId === undefined ? current.defaultProviderId ?? null : defaultProviderId,
      usage: current.usage,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: aiSettingsTable.id,
      set: { routing: nextRouting, defaultProviderId: defaultProviderId === undefined ? current.defaultProviderId ?? null : defaultProviderId, updatedAt: now },
    });

  return nextRouting;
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
