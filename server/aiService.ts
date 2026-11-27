import { GoogleGenAI, Type } from '@google/genai';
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
  lecturerId?: string;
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
        max_tokens: 4096,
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
      let data: { choices?: { message?: { content?: unknown } }[] };
      try {
        data = JSON.parse(rawBody) as { choices?: { message?: { content?: unknown } }[] };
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
      await incrementAiUsageRecord(usageActorId, options.feature, options.prompt.length, out.length, options.countRequest);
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
            maxOutputTokens: 4096,
          },
        });
        break;
      } catch (error) {
        if (attempt >= 2 || signal.aborted || !transientAiError(error)) throw error;
        await delay(250 * 2 ** attempt, signal);
      }
    }

    const text = (response.text ?? '').trim().slice(0, 250_000);
    await incrementAiUsageRecord(usageActorId, options.feature, options.prompt.length, text.length, options.countRequest);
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
