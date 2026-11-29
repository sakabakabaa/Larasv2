import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';
import { approveRubricOnlyForSubmission } from './helpers/approveRubricOnly.ts';

test('Global AI config CRUD, redacted lecturer status, fallback to builtin-gemini, and global execution', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p13-global-ai-secret';
  process.env.AI_PROVIDER_ALLOW_HOSTS = 'mock-ai';
  process.env.GEMINI_API_KEY = 'test-gemini-key-global';
  delete process.env.DATABASE_URL;

  const originalFetch = globalThis.fetch;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { generateTextWithAI }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../aiService.ts'),
  ]);

  await runMigrations();
  const db = getDb();

  const admin = await createTestAdminSession('ai-g-admin', 'ai-g-admin@example.test');
  const lec = await createTestUserWithSession({
    id: 'ai-g-lec',
    role: 'dosen',
    name: 'AI Global Lec',
    email: 'ai-g-lec@example.test',
  });
  const stu = await createTestUserWithSession({
    id: 'ai-g-stu',
    role: 'mahasiswa',
    name: 'AI Global Stu',
    email: 'ai-g-stu@example.test',
    nim: '77000001',
  });

  await db.insert(schema.courses).values({
    id: 'ai-g-course',
    lecturerId: lec.id,
    code: 'AI-G1',
    title: 'Global AI Course',
    instructor: 'AI Global Lec',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: {
      enabled: true,
      dailyMessageLimit: 10,
      usedToday: 0,
      hintsOnly: false,
      allowedFeatures: ['assistant', 'practice'],
    },
  });
  await db.insert(schema.enrollments).values({
    id: 'ai-g-enr',
    courseId: 'ai-g-course',
    studentId: stu.id,
    status: 'active',
  });

  const now = new Date();
  await db.insert(schema.assignments).values({
    id: 'ai-g-asg',
    courseId: 'ai-g-course',
    title: 'Essay 1',
    category: 'Assignments',
    dueDate: '2026-12-01',
    dueTime: '23:59',
    points: 100,
    publicToken: 'ai-g-pub',
    published: true,
    brief: '',
    instructions: [],
    rubric: [{ id: 'r1', title: 'Clarity', maxPoints: 100, exemplary: 'Clear', proficient: 'Good', developing: 'Needs work' }],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.submissions).values({
    id: 'ai-g-sub',
    assignmentId: 'ai-g-asg',
    courseId: 'ai-g-course',
    studentId: stu.id,
    status: 'submitted',
    textResponse: 'Photosynthesis converts light energy into chemical energy.',
    submittedAt: now.toISOString(),
    revisions: [],
    annotations: [],
    createdAt: now,
    updatedAt: now,
  });

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (token: string, method: string, path: string, body?: unknown) =>
    originalFetch(`${base}${path}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  const geminiUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('generativelanguage.googleapis.com')) {
      if (init?.signal?.aborted) throw new Error('Request aborted before Gemini mock');
      let aborted = false;
      const onAbort = () => { aborted = true; };
      init?.signal?.addEventListener('abort', onAbort, { once: true });
      try {
        geminiUrls.push(url);
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        const isGrading = bodyText.includes('Photosynthesis') || bodyText.includes('Clarity');
        const replyText = isGrading
          ? JSON.stringify({
              suggestedScore: 88,
              summaryFeedback: 'Solid explanation.',
              strengths: ['Accurate core definition'],
              improvements: ['Add reactants'],
              annotations: [],
              findings: [
                { quote: 'Photosynthesis converts light energy into chemical energy.', comment: 'Accurate summary', severity: 'positive', criterionId: 'r1' },
              ],
            })
          : 'Global Gemini response text.';
        if (aborted || init?.signal?.aborted) throw new Error('Request aborted');
        return new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: replyText }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      } finally {
        init?.signal?.removeEventListener('abort', onAbort);
      }
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    // 1. Clean fallback to builtin-gemini before any custom provider or routing exists
    const initialStatusRes = await req(lec.token, 'GET', '/api/ai/status');
    assert.equal(initialStatusRes.status, 200);
    const initialStatus = (await initialStatusRes.json()) as {
      configured: boolean;
      geminiConfigured: boolean;
      defaultProviderName: string;
      defaultModel: string;
      features: Record<string, { providerName: string; model: string; configured: boolean }>;
    };
    assert.equal(initialStatus.configured, true);
    assert.equal(initialStatus.geminiConfigured, true);
    assert.equal(initialStatus.defaultProviderName, 'LARAS Built-In Gemini');
    assert.equal(initialStatus.defaultModel, 'gemini-4-hydrogen');
    assert.equal('providers' in (initialStatus as Record<string, unknown>), false);

    // Fallback works for lecturer assistant with empty default config
    const fallbackAssist = await req(lec.token, 'POST', '/api/ai/lecturer-assistant', {
      message: 'Help me outline week 1',
      courseId: 'ai-g-course',
    });
    assert.equal(fallbackAssist.status, 200);
    const fallbackAssistBody = (await fallbackAssist.json()) as { modelUsed: string; output: string };
    assert.equal(fallbackAssistBody.modelUsed, 'gemini-4-hydrogen');

    // 2. Admin creates global OpenAI-compatible provider
    const createRes = await req(admin.token, 'POST', '/api/ai/providers', {
      name: 'Campus OpenAI Gateway',
      kind: 'openai-compatible',
      baseUrl: 'https://mock-ai/v1',
      model: 'campus-gpt-4o',
      apiKey: 'sk-super-secret-value-1234',
    });
    assert.equal(createRes.status, 200);
    const createdBody = (await createRes.json()) as {
      provider: { id: string; name: string; apiKeyMasked: string };
      providers: Array<{ id: string; name: string }>;
    };
    const providerId = createdBody.provider.id;
    assert.ok(providerId);
    assert.doesNotMatch(createdBody.provider.apiKeyMasked ?? '', /sk-super-secret/);

    // Lecturer CANNOT read /api/ai/settings or mutate providers
    assert.equal((await req(lec.token, 'GET', '/api/ai/settings')).status, 403);
    assert.equal((await req(lec.token, 'PATCH', `/api/ai/providers/${providerId}`, { model: 'hacked' })).status, 403);
    assert.equal((await req(lec.token, 'DELETE', `/api/ai/providers/${providerId}`)).status, 403);

    // Built-in provider cannot be modified or deleted even by admin
    assert.equal((await req(admin.token, 'PATCH', '/api/ai/providers/builtin-gemini', { name: 'Rename' })).status, 400);
    assert.equal((await req(admin.token, 'DELETE', '/api/ai/providers/builtin-gemini')).status, 400);

    // 3. Admin updates global routing to OpenAI-compatible provider for lecturerAssistant & gradingDraft
    const routeRes = await req(admin.token, 'PATCH', '/api/ai/routing', {
      defaultProviderId: providerId,
      routing: {
        lecturerAssistant: { providerId, model: 'campus-gpt-4o-mini' },
        gradingDraft: { providerId, model: 'campus-grader-v1' },
        studentAssistant: { providerId, model: 'campus-tutor-v1' },
      },
    });
    assert.equal(routeRes.status, 200);

    // Lecturer status reflects global provider name & model WITHOUT leaking keys, hints, URLs, or IDs
    const lecStatusRes = await req(lec.token, 'GET', '/api/ai/status');
    assert.equal(lecStatusRes.status, 200);
    const lecStatusText = await lecStatusRes.text();
    assert.doesNotMatch(lecStatusText, /sk-super-secret|mock-ai|1234/);
    assert.equal(lecStatusText.includes(providerId), false);
    const lecStatus = JSON.parse(lecStatusText) as typeof initialStatus;
    assert.equal(lecStatus.defaultProviderName, 'Campus OpenAI Gateway');
    assert.equal(lecStatus.features.lecturerAssistant.model, 'campus-gpt-4o-mini');
    assert.equal(lecStatus.features.gradingDraft.providerName, 'Campus OpenAI Gateway');

    // generateTextWithAI resolves global OpenAI-compatible provider & secret regardless of lecturerId
    const lookup = async () => [{ address: '93.184.216.34', family: 4 } as never];
    let seenAuth = '';
    let seenModel = '';
    const openAiResult = await generateTextWithAI(
      {
        feature: 'lecturerAssistant',
        lecturerId: 'unrelated-lecturer-id',
        systemInstruction: 'Be concise',
        prompt: 'Summarize syllabus',
      },
      {
        lookup,
        fetch: async (_url, init) => {
          const authHeader = (init?.headers as Record<string, string>)?.Authorization ?? '';
          seenAuth = authHeader;
          const parsed = JSON.parse(String(init?.body)) as { model: string };
          seenModel = parsed.model;
          return Response.json({ choices: [{ message: { content: 'OpenAI global response' } }] });
        },
      }
    );
    assert.equal(seenAuth, 'Bearer sk-super-secret-value-1234');
    assert.equal(seenModel, 'campus-gpt-4o-mini');
    assert.equal(openAiResult.modelUsed, 'campus-gpt-4o-mini');
    assert.equal(openAiResult.providerName, 'Campus OpenAI Gateway');

    // 4. Admin updates provider (active: false), so active resolution falls back cleanly to builtin-gemini
    const deactivateRes = await req(admin.token, 'PATCH', `/api/ai/providers/${providerId}`, {
      active: false,
    });
    assert.equal(deactivateRes.status, 200);

    // Admin re-routes features to builtin-gemini with custom model names & tests HTTP routes end-to-end
    const routeGeminiRes = await req(admin.token, 'PATCH', '/api/ai/routing', {
      defaultProviderId: 'builtin-gemini',
      routing: {
        lecturerAssistant: { providerId: 'builtin-gemini', model: 'gemini-custom-lec' },
        gradingDraft: { providerId: 'builtin-gemini', model: 'gemini-custom-grade' },
        studentAssistant: { providerId: 'builtin-gemini', model: 'gemini-custom-stu' },
      },
    });
    assert.equal(routeGeminiRes.status, 200);

    const lecHttpRes = await req(lec.token, 'POST', '/api/ai/lecturer-assistant', {
      message: 'Draft quiz ideas',
      courseId: 'ai-g-course',
    });
    assert.equal(lecHttpRes.status, 200);
    assert.equal(((await lecHttpRes.json()) as { modelUsed: string }).modelUsed, 'gemini-custom-lec');

    await approveRubricOnlyForSubmission('ai-g-sub');

    const gradeHttpRes = await req(lec.token, 'POST', '/api/ai/draft-evaluation', {
      submissionId: 'ai-g-sub',
    });
    assert.equal(gradeHttpRes.status, 200);
    assert.equal(((await gradeHttpRes.json()) as { modelUsed: string }).modelUsed, 'gemini-custom-grade');

    const stuHttpRes = await req(stu.token, 'POST', '/api/ai/student-help', {
      courseId: 'ai-g-course',
      mode: 'assistant',
      prompt: 'Explain photosynthesis',
    });
    assert.equal(stuHttpRes.status, 200);
    assert.equal(((await stuHttpRes.json()) as { modelUsed: string }).modelUsed, 'gemini-custom-stu');
    assert.ok(geminiUrls.some((u) => u.includes('gemini-custom-lec')));
    assert.ok(geminiUrls.some((u) => u.includes('gemini-custom-grade')));
    assert.ok(geminiUrls.some((u) => u.includes('gemini-custom-stu')));

    // 5. Admin deletes provider; settings reflect removal
    const delRes = await req(admin.token, 'DELETE', `/api/ai/providers/${providerId}`);
    assert.equal(delRes.status, 200);
    const afterDelSettings = (await (await req(admin.token, 'GET', '/api/ai/settings')).json()) as {
      providers: Array<{ id: string }>;
    };
    assert.deepEqual(afterDelSettings.providers.map((p) => p.id), ['builtin-gemini']);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
    delete process.env.AI_KEY_ENCRYPTION_SECRET;
    delete process.env.AI_PROVIDER_ALLOW_HOSTS;
    delete process.env.GEMINI_API_KEY;
  }
});
