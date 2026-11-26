import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptSecret } from '../ai/secretCrypto.ts';

test('AI routes isolate lecturer data and validate routing and provider payloads', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'ai-route-test-secret';
  delete process.env.DATABASE_URL;
  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }, aiRepo] = await Promise.all([
    import('../../server.ts'), import('../db/client.ts'), import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'), import('../repositories/aiSettingsRepo.ts'),
  ]);
  await runMigrations();
  const db = getDb();
  await db.insert(schema.users).values([
    { id: 'ai-admin', role: 'admin', name: 'AI Admin', email: 'ai-admin@example.test', initials: 'AD' },
    { id: 'ai-lecturer-a', role: 'dosen', name: 'AI Lecturer A', email: 'ai-a@example.test', initials: 'AA' },
    { id: 'ai-lecturer-b', role: 'dosen', name: 'AI Lecturer B', email: 'ai-b@example.test', initials: 'AB' },
    { id: 'ai-student-a', role: 'mahasiswa', name: 'AI Student A', email: 'student-a@example.test', nim: '11111111', initials: 'SA' },
    { id: 'ai-student-b', role: 'mahasiswa', name: 'AI Student B', email: 'student-b@example.test', nim: '22222222', initials: 'SB' },
  ]);
  const now = new Date();
  await db.insert(schema.aiProviders).values([
    { id: 'ai-provider-a', ownerId: 'ai-lecturer-a', name: 'Provider A', kind: 'openai-compatible', baseUrl: 'https://catalog-a.example.test/v1', model: 'model-a', encryptedApiKey: await encryptSecret('secret-a'), apiKeyHint: '••••a', createdAt: now, updatedAt: now },
    { id: 'ai-provider-b', ownerId: 'ai-lecturer-b', name: 'Provider B', kind: 'openai-compatible', baseUrl: 'https://catalog-b.example.test/v1', model: 'model-b', encryptedApiKey: await encryptSecret('secret-b'), apiKeyHint: '••••b', createdAt: now, updatedAt: now },
  ]);
  const limits = { enabled: true, dailyMessageLimit: 1, usedToday: 99, hintsOnly: true, allowedFeatures: ['assistant'] };
  await db.insert(schema.courses).values({
    id: 'ai-course', lecturerId: 'ai-lecturer-a', code: 'AI-101', title: 'AI Route Test', instructor: 'AI Lecturer A', semester: 'Test',
    coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: [], cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: limits,
  });
  await db.insert(schema.enrollments).values([
    { id: 'ai-enrollment-a', courseId: 'ai-course', studentId: 'ai-student-a', status: 'active' },
    { id: 'ai-enrollment-b', courseId: 'ai-course', studentId: 'ai-student-b', status: 'active' },
  ]);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await db.insert(schema.aiUsageDaily).values({ id: 'ai-student-a:student:ai-course:yesterday', lecturerId: 'ai-student-a', feature: 'student:ai-course', day: yesterday, requests: 8, estimatedTokens: 0, createdAt: now, updatedAt: now });
  const adminSession = await createSession('ai-admin');
  const sessionA = await createSession('ai-lecturer-a');
  const sessionB = await createSession('ai-lecturer-b');
  const studentA = await createSession('ai-student-a');
  const studentB = await createSession('ai-student-b');
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const headers = (token: string) => ({ 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
  const call = (token: string, path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { ...headers(token), ...(init.headers ?? {}) } });
  try {
    // Lecturers and students are forbidden from AI provider/settings/routing config routes
    for (const tok of [sessionA.token, sessionB.token, studentA.token]) {
      assert.equal((await call(tok, '/api/ai/settings')).status, 403);
      assert.equal((await call(tok, '/api/ai/providers', { method: 'POST', body: '{}' })).status, 403);
      assert.equal((await call(tok, '/api/ai/providers/ai-provider-a/models')).status, 403);
      assert.equal((await call(tok, '/api/ai/providers/ai-provider-a/test', { method: 'POST', body: '{}' })).status, 403);
      assert.equal((await call(tok, '/api/ai/routing', { method: 'PATCH', body: JSON.stringify({ defaultProviderId: 'builtin-gemini' }) })).status, 403);
    }

    const settingsAdmin = await call(adminSession.token, '/api/ai/settings');
    assert.equal(settingsAdmin.status, 200);
    const settingsBody = await settingsAdmin.json() as { providers: { id: string }[] };
    assert.deepEqual(settingsBody.providers.map((provider) => provider.id), ['builtin-gemini', 'ai-provider-a', 'ai-provider-b']);
    for (const path of ['/api/ai/providers/ai-provider-missing/models', '/api/ai/providers/ai-provider-missing/test']) {
      const response = await call(adminSession.token, path, path.endsWith('/test') ? { method: 'POST', body: '{}' } : {});
      assert.equal(response.status, 404, path);
    }
    const unknownKind = await call(adminSession.token, '/api/ai/providers', { method: 'POST', body: JSON.stringify({ name: 'Bad', kind: 'unknown', baseUrl: 'https://example.com', model: 'm', apiKey: 'x' }) });
    assert.equal(unknownKind.status, 400);
    const queryUrl = await call(adminSession.token, '/api/ai/providers', { method: 'POST', body: JSON.stringify({ name: 'Bad', kind: 'openai-compatible', baseUrl: 'https://example.com/v1?key=x', model: 'm', apiKey: 'x' }) });
    assert.equal(queryUrl.status, 400);

    assert.equal((await call(adminSession.token, '/api/ai/routing', { method: 'PATCH', body: JSON.stringify({ defaultProviderId: 'builtin-gemini' }) })).status, 200);
    assert.equal((await call(adminSession.token, '/api/ai/routing', { method: 'PATCH', body: JSON.stringify({ defaultProviderId: null }) })).status, 200);
    const cleared = await (await call(adminSession.token, '/api/ai/settings')).json() as { defaultProviderId: string | null };
    assert.equal(cleared.defaultProviderId, null);
    assert.equal((await call(adminSession.token, '/api/ai/routing', { method: 'PATCH', body: JSON.stringify({ routing: { unknownFeature: { providerId: '', model: '' } } }) })).status, 400);

    const badMode = await call(studentA.token, '/api/ai/student-help', { method: 'POST', body: JSON.stringify({ courseId: 'ai-course', mode: 'unknown', prompt: 'help' }) });
    assert.equal(badMode.status, 400);
    const practiceDisallowed = await call(studentA.token, '/api/ai/student-help', { method: 'POST', body: JSON.stringify({ courseId: 'ai-course', mode: 'practice_hint', prompt: 'help' }) });
    assert.equal(practiceDisallowed.status, 403);
    const requests = await Promise.all([0, 1].map(() => call(studentA.token, '/api/ai/student-help', { method: 'POST', body: JSON.stringify({ courseId: 'ai-course', mode: 'assistant', prompt: 'help' }) })));
    assert.deepEqual(requests.map((response) => response.status).sort(), [429, 502]);
    const studentUsageA = await aiRepo.getStudentAiUsageToday('ai-student-a', 'ai-course');
    assert.equal(studentUsageA, 1);
    const studentUsageB = await aiRepo.getStudentAiUsageToday('ai-student-b', 'ai-course');
    assert.equal(studentUsageB, 0);
    const workspaceA = await (await call(studentA.token, '/api/workspace')).json() as { courses: { studentAILimits: { usedToday: number } }[] };
    const workspaceB = await (await call(studentB.token, '/api/workspace')).json() as { courses: { studentAILimits: { usedToday: number } }[] };
    assert.equal(workspaceA.courses[0]?.studentAILimits.usedToday, 1);
    assert.equal(workspaceB.courses[0]?.studentAILimits.usedToday, 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await closeDatabase();
    delete process.env.AI_KEY_ENCRYPTION_SECRET;
  }
});
