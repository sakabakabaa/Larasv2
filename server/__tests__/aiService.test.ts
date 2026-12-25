import test from 'node:test';
import assert from 'node:assert/strict';
import { generateTextWithAI, runAgenticChatWithAI } from '../aiService.ts';

test('OpenAI-compatible AI calls retry transient errors, honor aborts, skip 4xx retries, pass schemas and cap output', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'ai-service-test-secret';
  delete process.env.DATABASE_URL;
  const [{ runMigrations, closeDatabase }, { addAiProviderRecord, updateAiRoutingRecord }] = await Promise.all([
    import('../db/client.ts'), import('../repositories/aiSettingsRepo.ts'),
  ]);
  await runMigrations();
  try {
    const provider = await addAiProviderRecord({ ownerId: 'ai-service-owner', name: 'Test provider', kind: 'openai-compatible', baseUrl: 'https://service-test.example.net/v1', model: 'provider-model', apiKey: 'test-key' });
    await updateAiRoutingRecord({ lecturerAssistant: { providerId: provider.id, model: 'selected-model' } });
    const lookup = async () => [{ address: '93.184.216.34', family: 4 } as never];
    const schema = { type: 'object', properties: { answer: { type: 'string' } } };
    let calls = 0;
    let payload: Record<string, unknown> | undefined;
    const successful = await generateTextWithAI({
      lecturerId: 'ai-service-owner', feature: 'lecturerAssistant', systemInstruction: 'Return JSON', prompt: 'Generate', jsonSchema: schema,
    }, {
      lookup,
      fetch: async (_url, init) => {
        calls += 1;
        payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (calls === 1) return new Response('busy', { status: 500 });
        return Response.json({ choices: [{ message: { content: 'x'.repeat(250_001) } }] });
      },
    });
    assert.equal(calls, 2);
    assert.equal(successful.modelUsed, 'selected-model');
    assert.equal(successful.text.length, 250_000);
    assert.deepEqual(payload?.response_format, { type: 'json_schema', json_schema: { name: 'response', strict: true, schema } });

    calls = 0;
    await assert.rejects(() => generateTextWithAI({
      lecturerId: 'ai-service-owner', feature: 'lecturerAssistant', systemInstruction: '', prompt: 'bad request',
    }, { lookup, fetch: async () => { calls += 1; return new Response('bad', { status: 400 }); } }), /HTTP 400/);
    assert.equal(calls, 1);

    calls = 0;
    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(() => generateTextWithAI({
      lecturerId: 'ai-service-owner', feature: 'lecturerAssistant', systemInstruction: '', prompt: 'cancel', signal: aborted.signal,
    }, { lookup, fetch: async (_url, init) => { calls += 1; assert.equal(init?.signal?.aborted, true); throw new Error('cancelled'); } }));
    assert.equal(calls, 1);

    calls = 0;
    await assert.rejects(() => generateTextWithAI({
      lecturerId: 'ai-service-owner', feature: 'lecturerAssistant', systemInstruction: '', prompt: 'timeout',
    }, { lookup, timeoutMs: 10, fetch: async (_url, init) => new Promise((_resolve, reject) => {
      calls += 1;
      if (init?.signal?.aborted) return reject(new Error('request timed out'));
      init?.signal?.addEventListener('abort', () => reject(new Error('request timed out')), { once: true });
    }) }));
    assert.equal(calls, 1);

    await assert.rejects(() => generateTextWithAI({
      lecturerId: 'ai-service-owner', feature: 'lecturerAssistant', systemInstruction: '', prompt: 'audio', inlineAudioOrImage: { mimeType: 'audio/wav', data: 'AA==' },
    }, { lookup, fetch: async () => { throw new Error('must not call transport'); } }), /does not support inline audio/);
    // A chat leaves room to think, answers on its last step, and never returns an empty answer.
    const sent: Array<Record<string, unknown>> = [];
    const chat = (answer: string | null, hasOtherResult?: () => boolean) => runAgenticChatWithAI({
      lecturerId: 'ai-service-owner', feature: 'lecturerAssistant', systemInstruction: '', messages: [{ role: 'user', text: 'nilai kosong' }],
      tools: [{ name: 'read', description: '', parameters: { type: 'object', properties: {} } }], onToolCall: async () => ({ ok: true }), maxSteps: 2, hasOtherResult,
    }, { lookup, fetch: async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ choices: [sent.length % 2 === 1
        ? { message: { content: null, tool_calls: [{ id: 'c1', function: { name: 'read', arguments: '{}' } }] } }
        : { finish_reason: answer ? 'stop' : 'length', message: { content: answer } }] });
    } });
    assert.equal((await chat('Ada 3 nilai kosong.')).text, 'Ada 3 nilai kosong.');
    assert.deepEqual(sent.map((b) => [b.tool_choice, Number(b.max_tokens) >= 16_000]), [['auto', true], ['none', true]]);
    await assert.rejects(() => chat(null), /no answer/);
    assert.equal((await chat(null, () => true)).text, '');
  } finally {
    await closeDatabase();
    delete process.env.AI_KEY_ENCRYPTION_SECRET;
  }
});
