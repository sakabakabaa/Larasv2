import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AdminAiUsageAnalytics,
  LecturerMonthlyUsageSummary,
} from '../../src/shared/aiUsageQuotas.ts';

test('AI usage tracking, lecturer monthly metrics, and admin quota APIs enforce roles and compute accurate quotas', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    { createSession },
    aiSettingsRepo,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../repositories/aiSettingsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();

  await db.insert(schema.users).values([
    {
      id: 'usage-admin',
      role: 'admin',
      name: 'Admin Kampus',
      email: 'usage-admin@example.test',
      initials: 'AK',
    },
    {
      id: 'usage-lec-1',
      role: 'dosen',
      name: 'Dr. Larasati',
      email: 'usage-lec-1@example.test',
      initials: 'DL',
    },
    {
      id: 'usage-lec-2',
      role: 'dosen',
      name: 'Prof. Budi',
      email: 'usage-lec-2@example.test',
      initials: 'PB',
    },
    {
      id: 'usage-student-1',
      role: 'mahasiswa',
      name: 'Rina Mahasiswa',
      email: 'usage-student-1@example.test',
      initials: 'RM',
    },
  ]);

  const courseId = 'usage-course-1';
  await db.insert(schema.courses).values({
    id: courseId,
    lecturerId: 'usage-lec-1',
    code: 'AI101',
    title: 'Pengantar AI',
    instructor: 'Dr. Larasati',
    semester: 'Ganjil 2026/2027',
    coverImage: '',
    scheduleLabel: 'Senin · 09:00',
    nextClassLabel: 'Ruang 201',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true },
  });

  const adminSession = await createSession('usage-admin');
  const lec1Session = await createSession('usage-lec-1');
  const studentSession = await createSession('usage-student-1');

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const apiFetch = (path: string, token: string, init?: RequestInit) =>
    fetch(`${base}${path}`, {
      ...init,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });

  try {
    // 1. Role enforcement
    const studentLecUsage = await apiFetch('/api/ai/lecturer-usage', studentSession.token);
    assert.equal(studentLecUsage.status, 403);

    const lecAdminUsage = await apiFetch('/api/admin/ai-usage?range=30d', lec1Session.token);
    assert.equal(lecAdminUsage.status, 403);

    const lecQuotaPatch = await apiFetch('/api/admin/ai-quotas/defaults', lec1Session.token, {
      method: 'PATCH',
      body: JSON.stringify({ monthlyTokenLimit: 100000 }),
    });
    assert.equal(lecQuotaPatch.status, 403);

    // 2. Record actual provider tokens + fallback estimation + activity generation + student usage
    await aiSettingsRepo.incrementAiUsageRecord('usage-lec-1', 'lecturerAssistant', 100, 100, true, 12_500);
    await aiSettingsRepo.incrementAiUsageRecord('usage-lec-1', 'gradingDraft', 700, 350, true); // fallback: round(1050/3.5)=300
    await aiSettingsRepo.incrementActivityGenerationRecord('usage-lec-1', 2);
    // Student assistant row should NOT pollute lec-1 personal lecturer quota,
    // and should roll up under studentAssistant in admin feature breakdown.
    const todayDay = new Date().toISOString().slice(0, 10);
    await db.insert(schema.aiUsageDaily).values({
      id: `usage-student-1:student:${courseId}:${todayDay}`,
      lecturerId: 'usage-student-1',
      feature: `student:${courseId}`,
      day: todayDay,
      requests: 1,
      estimatedTokens: 1_500,
    });

    // Confirmed action via lecturer assistant also increments activity generations
    const actionResp = await apiFetch('/api/ai/lecturer-assistant/execute-action', lec1Session.token, {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        actionType: 'create_assignment',
        payload: {
          title: 'Tugas Eksplorasi Model',
          category: 'Essays',
          dueDate: '2026-12-20',
          dueTime: '23:59',
          points: 100,
          brief: 'Jelaskan konsep tokenisasi pada LLM.',
          instructions: ['Tulis minimal 300 kata.'],
          criteria: [{ title: 'Analisis', maxPoints: 100 }],
        },
      }),
    });
    assert.equal(actionResp.status, 201);

    // 3. Lecturer monthly usage check
    const lecUsageResp = await apiFetch('/api/ai/lecturer-usage', lec1Session.token);
    assert.equal(lecUsageResp.status, 200);
    const lecUsage = (await lecUsageResp.json()) as LecturerMonthlyUsageSummary;
    assert.equal(lecUsage.tokensUsed, 12_800);
    assert.equal(lecUsage.generationsUsed, 3); // 2 recorded + 1 confirmed create_assignment
    assert.equal(lecUsage.requestsThisMonth, 2); // lecturerAssistant + gradingDraft
    assert.equal(lecUsage.status, 'normal');
    assert.equal(lecUsage.hasCustomOverride, false);

    // 4. Validation errors on quota defaults
    const invalidDefaultResp = await apiFetch('/api/admin/ai-quotas/defaults', adminSession.token, {
      method: 'PATCH',
      body: JSON.stringify({ monthlyTokenLimit: 100 }), // below minimum 1,000
    });
    assert.equal(invalidDefaultResp.status, 400);

    // 5. Lower institutional default quota to trigger soft warning (`approaching` -> `exceeded`)
    const approachingPatch = await apiFetch('/api/admin/ai-quotas/defaults', adminSession.token, {
      method: 'PATCH',
      body: JSON.stringify({
        monthlyTokenLimit: 15_000,
        monthlyGenerationLimit: 10,
        warningThresholdPct: 80,
      }),
    });
    assert.equal(approachingPatch.status, 200);

    const lecApproaching = (await (
      await apiFetch('/api/ai/lecturer-usage', lec1Session.token)
    ).json()) as LecturerMonthlyUsageSummary;
    assert.equal(lecApproaching.tokenLimit, 15_000);
    assert.equal(lecApproaching.tokenStatus, 'approaching'); // 12,800 / 15,000 = 85.3% >= 80%
    assert.equal(lecApproaching.status, 'approaching');

    const exceededPatch = await apiFetch('/api/admin/ai-quotas/defaults', adminSession.token, {
      method: 'PATCH',
      body: JSON.stringify({
        monthlyTokenLimit: 10_000,
        monthlyGenerationLimit: 10,
        warningThresholdPct: 80,
      }),
    });
    assert.equal(exceededPatch.status, 200);

    const lecExceeded = (await (
      await apiFetch('/api/ai/lecturer-usage', lec1Session.token)
    ).json()) as LecturerMonthlyUsageSummary;
    assert.equal(lecExceeded.tokenStatus, 'exceeded');
    assert.equal(lecExceeded.status, 'exceeded');

    // 6. Per-lecturer custom override rejects non-lecturer and restores `normal` for lec-1
    const badTargetOverride = await apiFetch(
      '/api/admin/ai-quotas/lecturers/usage-student-1',
      adminSession.token,
      {
        method: 'PUT',
        body: JSON.stringify({ monthlyTokenLimit: 500_000, monthlyGenerationLimit: 100 }),
      }
    );
    assert.equal(badTargetOverride.status, 404);

    const overrideResp = await apiFetch(
      '/api/admin/ai-quotas/lecturers/usage-lec-1',
      adminSession.token,
      {
        method: 'PUT',
        body: JSON.stringify({
          monthlyTokenLimit: 100_000,
          monthlyGenerationLimit: 80,
          note: 'Pilot mata kuliah besar',
        }),
      }
    );
    assert.equal(overrideResp.status, 200);

    const lecAfterOverride = (await (
      await apiFetch('/api/ai/lecturer-usage', lec1Session.token)
    ).json()) as LecturerMonthlyUsageSummary;
    assert.equal(lecAfterOverride.hasCustomOverride, true);
    assert.equal(lecAfterOverride.tokenLimit, 100_000);
    assert.equal(lecAfterOverride.generationLimit, 80);
    assert.equal(lecAfterOverride.status, 'normal');

    // 7. Admin analytics endpoint aggregates daily series, feature breakdown, and lecturers
    const adminAnalyticsResp = await apiFetch('/api/admin/ai-usage?range=30d', adminSession.token);
    assert.equal(adminAnalyticsResp.status, 200);
    const analytics = (await adminAnalyticsResp.json()) as AdminAiUsageAnalytics;
    assert.equal(analytics.range, '30d');
    assert.equal(analytics.totals.tokens, 14_300); // 12,800 lec-1 + 1,500 student
    assert.equal(analytics.totals.requests, 3); // 2 lec-1 + 1 student
    assert.equal(analytics.totals.generations, 3);
    assert.equal(analytics.totals.activeLecturers, 1);
    assert.equal(analytics.lecturers.length, 2);
    assert.equal(analytics.dailySeries.length, 30);

    const studentFeature = analytics.byFeature.find((f) => f.feature === 'studentAssistant');
    assert.ok(studentFeature);
    assert.equal(studentFeature.tokens, 1_500);

    const lec1Row = analytics.lecturers.find((l) => l.lecturerId === 'usage-lec-1');
    assert.ok(lec1Row);
    assert.equal(lec1Row.rangeTokens, 12_800);
    assert.equal(lec1Row.rangeGenerations, 3);
    assert.equal(lec1Row.hasCustomOverride, true);
    assert.equal(lec1Row.overrideNote, 'Pilot mata kuliah besar');

    // 8. Delete custom override restores institutional defaults
    const deleteOverrideResp = await apiFetch(
      '/api/admin/ai-quotas/lecturers/usage-lec-1',
      adminSession.token,
      { method: 'DELETE' }
    );
    assert.equal(deleteOverrideResp.status, 200);

    const lecReset = (await (
      await apiFetch('/api/ai/lecturer-usage', lec1Session.token)
    ).json()) as LecturerMonthlyUsageSummary;
    assert.equal(lecReset.hasCustomOverride, false);
    assert.equal(lecReset.tokenLimit, 10_000);
    assert.equal(lecReset.status, 'exceeded');

    // 9. Verify admin audit log recorded quota mutations
    const auditLogs = await db.select().from(schema.auditLogs);
    const quotaActions = auditLogs.map((entry) => entry.action);
    assert.ok(quotaActions.includes('Updated AI Monthly Quota Defaults'));
    assert.ok(quotaActions.includes('Updated Lecturer AI Quota Override'));
    assert.ok(quotaActions.includes('Reset Lecturer AI Quota Override'));
  } finally {
    server.close();
    await closeDatabase();
  }
});
