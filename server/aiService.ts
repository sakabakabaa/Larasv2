import { FunctionCallingConfigMode, GoogleGenAI, Type } from '@google/genai';
import { fetchWithProviderGuard } from './ai/hostGuard.ts';
import type { ProviderDnsLookup } from './ai/hostGuard.ts';
import { resolveAiRoute } from './ai/routingResolver.ts';
import { logServerError } from './errorLogger.ts';
import {
  FeatureModelRouting,
  getAiSettingsState,
  incrementAiUsageRecord,
  getAiProviderSecret,
} from './repositories/aiSettingsRepo.ts';

async function readResponseLimited(response: Response, signal?: AbortSignal): Promise<string> {
  if (!response.body) throw new Error('Provider response is empty.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      if (signal?.aborted) { await reader.cancel(); throw new Error('AI request cancelled.'); }
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 1024 * 1024) { await reader.cancel(); throw new Error('Provider response exceeds 1 MiB.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder().decode(body);
}

const delay = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(new Error('AI request cancelled.'));
  const onAbort = () => { clearTimeout(timer); reject(new Error('AI request cancelled.')); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
  signal?.addEventListener('abort', onAbort, { once: true });
});

function transientAiError(error: unknown): boolean {
  const status = error && typeof error === 'object' && 'status' in error ? Number((error as { status?: unknown }).status) : 0;
  if (error instanceof Error && /unsafe or unavailable|redirects are not allowed/i.test(error.message)) return false;
  return status === 429 || status >= 500 || (!status && !(error instanceof Error && /4\d\d/.test(error.message)));
}

class AiProviderCallError extends Error {
  readonly status: number;
  readonly errorCode: 'AI_PROVIDER_FAILURE' | 'AI_TIMEOUT' | 'AI_INVALID_OUTPUT';
  readonly safeSummary: string;

  constructor(
    message: string,
    status: number,
    errorCode: 'AI_PROVIDER_FAILURE' | 'AI_TIMEOUT' | 'AI_INVALID_OUTPUT',
    safeSummary?: string
  ) {
    super(message);
    this.name = 'AiProviderCallError';
    this.status = status;
    this.errorCode = errorCode;
    this.safeSummary = safeSummary ?? message;
  }
}

function extractGeminiTotalTokens(meta: unknown): number | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const m = meta as {
    totalTokenCount?: number;
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  if (typeof m.totalTokenCount === 'number' && Number.isFinite(m.totalTokenCount) && m.totalTokenCount > 0) {
    return Math.round(m.totalTokenCount);
  }
  const sum =
    (typeof m.promptTokenCount === 'number' && Number.isFinite(m.promptTokenCount) ? m.promptTokenCount : 0) +
    (typeof m.candidatesTokenCount === 'number' && Number.isFinite(m.candidatesTokenCount)
      ? m.candidatesTokenCount
      : 0);
  return sum > 0 ? Math.round(sum) : undefined;
}

function extractOpenAiTotalTokens(usage: unknown): number | undefined {
  if (!usage || typeof usage !== 'object') return undefined;
  const u = usage as {
    total_tokens?: number;
    prompt_tokens?: number;
    completion_tokens?: number;
  };
  if (typeof u.total_tokens === 'number' && Number.isFinite(u.total_tokens) && u.total_tokens > 0) {
    return Math.round(u.total_tokens);
  }
  const sum =
    (typeof u.prompt_tokens === 'number' && Number.isFinite(u.prompt_tokens) ? u.prompt_tokens : 0) +
    (typeof u.completion_tokens === 'number' && Number.isFinite(u.completion_tokens)
      ? u.completion_tokens
      : 0);
  return sum > 0 ? Math.round(sum) : undefined;
}

/**
 * Models that think first spend this limit on thinking too, and answer with nothing once it is
 * used up. So the caller's limit is for the answer, with room to think on top.
 */
const THINKING_TOKENS = 12_288;
const outputTokenLimit = (answerTokens = 4096) =>
  Math.min(32_768, Math.max(256, Math.round(answerTokens)) + THINKING_TOKENS);

const emptyAnswerError = () =>
  new AiProviderCallError(
    'The AI gave no answer. Please try again.',
    502,
    'AI_INVALID_OUTPUT',
    'AI provider returned an empty answer.'
  );

function classifyAiFailure(
  error: unknown,
  timeoutAborted: boolean
): { status: number; errorCode: 'AI_PROVIDER_FAILURE' | 'AI_TIMEOUT' | 'AI_INVALID_OUTPUT'; summary: string } {
  if (error instanceof AiProviderCallError) {
    return {
      status: error.status,
      errorCode: error.errorCode,
      summary: error.safeSummary,
    };
  }
  const msg = error instanceof Error ? error.message : String(error ?? 'AI provider failure');
  const errName = error instanceof Error ? error.name : '';
  const errStatus =
    error && typeof error === 'object' && 'status' in error && typeof error.status === 'number'
      ? error.status
      : undefined;

  if (timeoutAborted || errName === 'TimeoutError' || /timed?\s*out/i.test(msg)) {
    return {
      status: 504,
      errorCode: 'AI_TIMEOUT',
      summary: 'AI provider request timed out.',
    };
  }
  if (
    error instanceof SyntaxError ||
    /invalid (?:json|output)|response is empty|exceeds 1 MiB/i.test(msg)
  ) {
    return {
      status: 502,
      errorCode: 'AI_INVALID_OUTPUT',
      summary: 'AI provider returned invalid output.',
    };
  }
  const status =
    typeof errStatus === 'number' && errStatus >= 400 && errStatus < 600 ? errStatus : 502;
  return {
    status,
    errorCode: 'AI_PROVIDER_FAILURE',
    summary: msg,
  };
}

function getGeminiClient(signal?: AbortSignal): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to run live AI generations.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
      ...(signal ? {
        fetch: (input, init) => fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
        }),
      } : {}),
    },
  });
}

export async function generateTextWithAI(options: {
  feature: keyof FeatureModelRouting;
  systemInstruction: string;
  prompt: string;
  jsonSchema?: Record<string, unknown>;
  inlineAudioOrImage?: { mimeType: string; data: string };
  maxOutputTokens?: number;
  lecturerId?: string;
  studentId?: string;
  courseId?: string;
  signal?: AbortSignal;
  countRequest?: boolean;
}, transportDeps: { fetch?: typeof fetch; lookup?: ProviderDnsLookup; timeoutMs?: number } = {}): Promise<{ text: string; modelUsed: string; providerName: string }> {
  const aiRoute = `ai:${options.feature}`;
  let resolvedProviderId: string | null = null;
  const timeoutSignal = AbortSignal.timeout(transportDeps.timeoutMs ?? 30_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;

  try {
    const { providers, routing, defaultProviderId } = await getAiSettingsState();
    const activeProviders = providers.filter((p) => p.active !== false);
    const route = routing[options.feature];
    const choice = resolveAiRoute({
      featureChoice: route,
      providers: activeProviders.map((p) => ({ id: p.id, model: p.model, isDefault: p.id === defaultProviderId, incompatible: p.kind === 'codex' })),
      deploymentDefault: { id: 'builtin-gemini', model: 'gemini-4-hydrogen' },
    });
    if ('error' in choice) throw new Error(choice.error);
    const provider = activeProviders.find((p) => p.id === choice.providerId) ?? activeProviders[0];
    if (!provider) throw new Error('No compatible AI provider is configured.');
    resolvedProviderId = provider.id;
    const usageActorId = options.lecturerId ?? 'system';

    if (provider.kind === 'openai-compatible' && provider.baseUrl) {
      if (options.inlineAudioOrImage?.mimeType.startsWith('audio/')) throw new Error('This provider does not support inline audio input.');
      const apiKey = await getAiProviderSecret(provider.id);
      if (!apiKey) throw new Error(`API key for "${provider.name}" is not configured.`);
      const payload = JSON.stringify({
        model: choice.model || provider.model,
        messages: [
          { role: 'system', content: options.systemInstruction },
          { role: 'user', content: options.inlineAudioOrImage ? [
            { type: 'text', text: options.prompt },
            { type: 'image_url', image_url: { url: `data:${options.inlineAudioOrImage.mimeType};base64,${options.inlineAudioOrImage.data}` } },
          ] : options.prompt },
        ],
        max_tokens: outputTokenLimit(options.maxOutputTokens),
        ...(options.jsonSchema ? { response_format: { type: 'json_schema', json_schema: { name: 'response', strict: true, schema: options.jsonSchema } } } : {}),
      });
      const providerEndpoint = /\/chat\/completions\/?$/.test(provider.baseUrl)
        ? provider.baseUrl
        : `${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`;
      let resp: Response | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          resp = await fetchWithProviderGuard(providerEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: payload,
            signal,
          }, transportDeps);
          if (!resp) throw new Error('Provider endpoint is unsafe or unavailable.');
          if (resp && (resp.status === 429 || resp.status >= 500) && attempt < 2) {
            await resp.body?.cancel();
            await delay(250 * 2 ** attempt, options.signal);
            continue;
          }
          break;
        } catch (error) {
          if (signal.aborted || attempt === 2 || !transientAiError(error)) throw error;
          await delay(250 * 2 ** attempt, signal);
        }
      }
      if (!resp) throw new Error('Provider endpoint is unsafe or unavailable.');
      if (!resp.ok) {
        throw new AiProviderCallError(
          `Custom provider returned HTTP ${resp.status}`,
          resp.status,
          'AI_PROVIDER_FAILURE',
          `Custom provider returned HTTP ${resp.status}`
        );
      }
      const rawBody = await readResponseLimited(resp, options.signal);
      let data: {
        choices?: { message?: { content?: unknown } }[];
        usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
      };
      try {
        data = JSON.parse(rawBody) as {
          choices?: { message?: { content?: unknown } }[];
          usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
        };
      } catch {
        throw new AiProviderCallError(
          'AI provider returned invalid JSON output.',
          502,
          'AI_INVALID_OUTPUT',
          'AI provider returned invalid JSON output.'
        );
      }
      if (!data || !Array.isArray(data.choices)) {
        throw new AiProviderCallError(
          'AI provider returned invalid output structure.',
          502,
          'AI_INVALID_OUTPUT',
          'AI provider returned invalid output structure.'
        );
      }
      const rawContent = data.choices[0]?.message?.content;
      const out = (typeof rawContent === 'string' ? rawContent : '').slice(0, 250_000);
      const actualTokens = extractOpenAiTotalTokens(data.usage);
      await incrementAiUsageRecord(
        usageActorId,
        options.feature,
        options.prompt.length,
        out.length,
        options.countRequest,
        actualTokens,
        {
          providerId: provider.id,
          model: choice.model || provider.model,
          studentId: options.studentId,
          courseId: options.courseId,
        }
      );
      return {
        text: out,
        modelUsed: choice.model || provider.model,
        providerName: provider.name,
      };
    }

    const ai = getGeminiClient(signal);
    const model = choice.model || provider.model;

    const contents = options.inlineAudioOrImage
      ? {
          parts: [
            { inlineData: options.inlineAudioOrImage },
            { text: options.prompt },
          ],
        }
      : options.prompt;

    let response;
    for (let attempt = 0; ; attempt += 1) {
      try {
        response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction: options.systemInstruction,
            ...(options.jsonSchema
              ? { responseMimeType: 'application/json', responseSchema: options.jsonSchema }
              : {}),
            maxOutputTokens: outputTokenLimit(options.maxOutputTokens),
          },
        });
        break;
      } catch (error) {
        if (attempt >= 2 || signal.aborted || !transientAiError(error)) throw error;
        await delay(250 * 2 ** attempt, signal);
      }
    }

    const text = (response.text ?? '').trim().slice(0, 250_000);
    const actualTokens = extractGeminiTotalTokens(response.usageMetadata);
    await incrementAiUsageRecord(
      usageActorId,
      options.feature,
      options.prompt.length,
      text.length,
      options.countRequest,
      actualTokens,
      {
        providerId: provider.id,
        model,
        studentId: options.studentId,
        courseId: options.courseId,
      }
    );
    return { text, modelUsed: model, providerName: provider.name };
  } catch (error) {
    const callerCancelled = Boolean(options.signal?.aborted && !timeoutSignal.aborted);
    if (!callerCancelled) {
      const classified = classifyAiFailure(error, timeoutSignal.aborted);
      logServerError({
        err: error,
        status: classified.status,
        source: 'server',
        route: aiRoute,
        method: 'POST',
        errorCode: classified.errorCode,
        summaryOverride: classified.summary,
        aiProviderId: resolvedProviderId,
      });
    }
    throw error;
  }
}

export interface AgentToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AgentChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export async function runAgenticChatWithAI(
  options: {
    feature: keyof FeatureModelRouting;
    systemInstruction: string;
    messages: AgentChatMessage[];
    tools: AgentToolDeclaration[];
    onToolCall: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
    maxSteps?: number;
    lecturerId?: string;
    studentId?: string;
    courseId?: string;
    signal?: AbortSignal;
    countRequest?: boolean;
    /** True when a tool already produced something to show, so an answer without text is fine. */
    hasOtherResult?: () => boolean;
  },
  transportDeps: { fetch?: typeof fetch; lookup?: ProviderDnsLookup; timeoutMs?: number } = {}
): Promise<{ text: string; modelUsed: string; providerName: string; toolsUsed: string[] }> {
  const aiRoute = `ai:${options.feature}`;
  let resolvedProviderId: string | null = null;
  const maxSteps = Math.max(1, Math.min(8, options.maxSteps ?? 5));
  const timeoutSignal = AbortSignal.timeout(transportDeps.timeoutMs ?? 120_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  const toolsUsed: string[] = [];

  const totalInputChars =
    options.systemInstruction.length +
    options.messages.reduce((sum, m) => sum + m.text.length, 0);

  try {
    const { providers, routing, defaultProviderId } = await getAiSettingsState();
    const activeProviders = providers.filter((p) => p.active !== false);
    const route = routing[options.feature];
    const choice = resolveAiRoute({
      featureChoice: route,
      providers: activeProviders.map((p) => ({
        id: p.id,
        model: p.model,
        isDefault: p.id === defaultProviderId,
        incompatible: p.kind === 'codex',
      })),
      deploymentDefault: { id: 'builtin-gemini', model: 'gemini-4-hydrogen' },
    });
    if ('error' in choice) throw new Error(choice.error);
    const provider = activeProviders.find((p) => p.id === choice.providerId) ?? activeProviders[0];
    if (!provider) throw new Error('No compatible AI provider is configured.');
    resolvedProviderId = provider.id;
    const usageActorId = options.lecturerId ?? 'system';
    const model = choice.model || provider.model;

    if (provider.kind === 'openai-compatible' && provider.baseUrl) {
      const apiKey = await getAiProviderSecret(provider.id);
      if (!apiKey) throw new Error(`API key for "${provider.name}" is not configured.`);
      const providerEndpoint = /\/chat\/completions\/?$/.test(provider.baseUrl)
        ? provider.baseUrl
        : `${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`;

      const openAiMessages: Array<Record<string, unknown>> = [
        { role: 'system', content: options.systemInstruction },
        ...options.messages.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.text,
        })),
      ];
      const openAiTools =
        options.tools.length > 0
          ? options.tools.map((t) => ({
              type: 'function',
              function: {
                name: t.name,
                description: t.description,
                parameters: t.parameters,
              },
            }))
          : undefined;

      let finalText = '';
      let openAiActualTokens = 0;
      for (let step = 0; step < maxSteps; step += 1) {
        const payload = JSON.stringify({
          model,
          messages: openAiMessages,
          ...(openAiTools ? { tools: openAiTools, tool_choice: step === maxSteps - 1 ? 'none' : 'auto' } : {}),
          max_tokens: outputTokenLimit(),
        });

        let resp: Response | null = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            resp = await fetchWithProviderGuard(
              providerEndpoint,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
                body: payload,
                signal,
              },
              transportDeps
            );
            if (!resp) throw new Error('Provider endpoint is unsafe or unavailable.');
            if ((resp.status === 429 || resp.status >= 500) && attempt < 2) {
              await resp.body?.cancel();
              await delay(250 * 2 ** attempt, signal);
              continue;
            }
            break;
          } catch (error) {
            if (signal.aborted || attempt === 2 || !transientAiError(error)) throw error;
            await delay(250 * 2 ** attempt, signal);
          }
        }
        if (!resp) throw new Error('Provider endpoint is unsafe or unavailable.');
        if (!resp.ok) {
          throw new AiProviderCallError(
            `Custom provider returned HTTP ${resp.status}`,
            resp.status,
            'AI_PROVIDER_FAILURE',
            `Custom provider returned HTTP ${resp.status}`
          );
        }

        const rawBody = await readResponseLimited(resp, signal);
        let data: {
          choices?: Array<{
            message?: {
              content?: unknown;
              tool_calls?: Array<{
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
          usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
        };
        try {
          data = JSON.parse(rawBody);
        } catch {
          throw new AiProviderCallError(
            'AI provider returned invalid JSON output.',
            502,
            'AI_INVALID_OUTPUT',
            'AI provider returned invalid JSON output.'
          );
        }

        const stepTokens = extractOpenAiTotalTokens(data?.usage);
        if (stepTokens) openAiActualTokens += stepTokens;

        const msg = data?.choices?.[0]?.message;
        const toolCalls = Array.isArray(msg?.tool_calls) ? msg!.tool_calls : [];
        const contentStr = typeof msg?.content === 'string' ? msg.content.trim() : '';

        if (toolCalls.length === 0 || step === maxSteps - 1) {
          finalText = contentStr;
          break;
        }

        openAiMessages.push({
          role: 'assistant',
          content: contentStr || null,
          tool_calls: toolCalls,
        });

        for (const call of toolCalls) {
          const toolName = call.function?.name ?? '';
          let parsedArgs: Record<string, unknown> = {};
          if (call.function?.arguments) {
            try {
              const parsed = JSON.parse(call.function.arguments);
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                parsedArgs = parsed as Record<string, unknown>;
              }
            } catch {
              parsedArgs = {};
            }
          }
          if (toolName && !toolsUsed.includes(toolName)) toolsUsed.push(toolName);
          let toolResult: Record<string, unknown>;
          try {
            toolResult = await options.onToolCall(toolName, parsedArgs);
          } catch (err) {
            toolResult = { error: err instanceof Error ? err.message : 'Tool execution failed.' };
          }
          openAiMessages.push({
            role: 'tool',
            tool_call_id: call.id ?? `call-${Date.now()}`,
            content: JSON.stringify(toolResult),
          });
        }
      }

      const out = finalText.slice(0, 250_000);
      await incrementAiUsageRecord(
        usageActorId,
        options.feature,
        totalInputChars,
        out.length,
        options.countRequest,
        openAiActualTokens > 0 ? openAiActualTokens : undefined,
        {
          providerId: provider.id,
          model,
          studentId: options.studentId,
          courseId: options.courseId,
        }
      );
      if (!out && !options.hasOtherResult?.()) throw emptyAnswerError();
      return { text: out, modelUsed: model, providerName: provider.name, toolsUsed };
    }

    // Built-in Gemini (@google/genai) multi-turn + function calling loop
    const ai = getGeminiClient(signal);
    const geminiContents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> =
      options.messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }],
      }));

    const geminiTools =
      options.tools.length > 0
        ? [
            {
              functionDeclarations: options.tools.map((t) => ({
                name: t.name,
                description: t.description,
                parametersJsonSchema: t.parameters,
              })),
            },
          ]
        : undefined;

    let finalText = '';
    let geminiActualTokens = 0;
    for (let step = 0; step < maxSteps; step += 1) {
      let response;
      for (let attempt = 0; ; attempt += 1) {
        try {
          response = await ai.models.generateContent({
            model,
            contents: geminiContents,
            config: {
              systemInstruction: options.systemInstruction,
              ...(geminiTools ? { tools: geminiTools } : {}),
              ...(geminiTools && step === maxSteps - 1
                ? { toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } } }
                : {}),
              maxOutputTokens: outputTokenLimit(),
            },
          });
          break;
        } catch (error) {
          if (attempt >= 2 || signal.aborted || !transientAiError(error)) throw error;
          await delay(250 * 2 ** attempt, signal);
        }
      }

      const stepTokens = extractGeminiTotalTokens(response.usageMetadata);
      if (stepTokens) geminiActualTokens += stepTokens;

      const functionCalls = response.functionCalls ?? [];
      const textChunk = (response.text ?? '').trim();

      if (functionCalls.length === 0 || step === maxSteps - 1) {
        finalText = textChunk;
        break;
      }

      const modelParts = response.candidates?.[0]?.content?.parts as
        | Array<Record<string, unknown>>
        | undefined;
      geminiContents.push({
        role: 'model',
        parts:
          modelParts && modelParts.length > 0
            ? modelParts
            : functionCalls.map((fc) => ({
                functionCall: {
                  id: fc.id,
                  name: fc.name,
                  args: fc.args ?? {},
                },
              })),
      });

      const responseParts: Array<Record<string, unknown>> = [];
      for (const fc of functionCalls) {
        const toolName = fc.name ?? '';
        const args =
          fc.args && typeof fc.args === 'object' && !Array.isArray(fc.args)
            ? (fc.args as Record<string, unknown>)
            : {};
        if (toolName && !toolsUsed.includes(toolName)) toolsUsed.push(toolName);
        let toolResult: Record<string, unknown>;
        try {
          toolResult = await options.onToolCall(toolName, args);
        } catch (err) {
          toolResult = { error: err instanceof Error ? err.message : 'Tool execution failed.' };
        }
        responseParts.push({
          functionResponse: {
            ...(fc.id ? { id: fc.id } : {}),
            name: toolName,
            response: toolResult,
          },
        });
      }

      geminiContents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    const out = finalText.slice(0, 250_000);
    await incrementAiUsageRecord(
      usageActorId,
      options.feature,
      totalInputChars,
      out.length,
      options.countRequest,
      geminiActualTokens > 0 ? geminiActualTokens : undefined,
      {
        providerId: provider.id,
        model,
        studentId: options.studentId,
        courseId: options.courseId,
      }
    );
    if (!out && !options.hasOtherResult?.()) throw emptyAnswerError();
    return { text: out, modelUsed: model, providerName: provider.name, toolsUsed };
  } catch (error) {
    const callerCancelled = Boolean(options.signal?.aborted && !timeoutSignal.aborted);
    if (!callerCancelled) {
      const classified = classifyAiFailure(error, timeoutSignal.aborted);
      logServerError({
        err: error,
        status: classified.status,
        source: 'server',
        route: aiRoute,
        method: 'POST',
        errorCode: classified.errorCode,
        summaryOverride: classified.summary,
        aiProviderId: resolvedProviderId,
      });
    }
    throw error;
  }
}

export const DRAFT_ASSIGNMENT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    brief: { type: Type.STRING },
    instructions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    rubric: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          maxPoints: { type: Type.INTEGER },
          exemplary: { type: Type.STRING },
          proficient: { type: Type.STRING },
          developing: { type: Type.STRING },
        },
      },
    },
  },
};

export const GRADING_DRAFT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    suggestedScore: { type: Type.INTEGER },
    summaryFeedback: { type: Type.STRING },
    strengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    improvements: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    annotations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          quote: { type: Type.STRING },
          comment: { type: Type.STRING },
        },
      },
    },
    findings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          quote: { type: Type.STRING },
          comment: { type: Type.STRING },
          severity: { type: Type.STRING },
          criterionId: { type: Type.STRING },
        },
      },
    },
  },
};

export const QUIZ_DRAFT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          prompt: { type: Type.STRING },
          promptDe: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          correctIndex: { type: Type.INTEGER },
          explanation: { type: Type.STRING },
          hint: { type: Type.STRING },
        },
      },
    },
  },
};
