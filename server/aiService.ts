import { GoogleGenAI, Type } from '@google/genai';
import { validateProviderEndpointUrl } from './security.ts';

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

export const aiProviders: CustomProviderConfig[] = [
  {
    id: 'builtin-gemini',
    name: 'Alder Built-In Gemini',
    kind: 'gemini-builtin',
    model: 'gemini-4-hydrogen',
  },
];

export const aiFeatureRouting: FeatureModelRouting = {
  lecturerAssistant: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  studentAssistant: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  gradingDraft: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  practiceAndQuiz: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  rpsAndActivity: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
};

export const aiUsage: AIUsageStats = {
  totalRequests: 18,
  estimatedTokens: 24680,
  byFeature: {
    lecturerAssistant: 5,
    studentAssistant: 6,
    gradingDraft: 3,
    practiceAndQuiz: 3,
    rpsAndActivity: 1,
  },
};

function getGeminiClient(): GoogleGenAI {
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
    },
  });
}

function recordUsage(feature: keyof FeatureModelRouting, promptLen: number, outputLen: number) {
  aiUsage.totalRequests += 1;
  aiUsage.estimatedTokens += Math.round((promptLen + outputLen) / 3.5);
  aiUsage.byFeature[feature] = (aiUsage.byFeature[feature] ?? 0) + 1;
}

export async function generateTextWithAI(options: {
  feature: keyof FeatureModelRouting;
  systemInstruction: string;
  prompt: string;
  jsonSchema?: Record<string, unknown>;
  inlineAudioOrImage?: { mimeType: string; data: string };
}): Promise<{ text: string; modelUsed: string; providerName: string }> {
  const route = aiFeatureRouting[options.feature];
  const provider =
    aiProviders.find((p) => p.id === route.providerId) ?? aiProviders[0];

  // If custom OpenAI-compatible provider is selected, enforce strict SSRF check before fetch
  if (provider.kind === 'openai-compatible' && provider.baseUrl) {
    const check = validateProviderEndpointUrl(provider.baseUrl);
    if (!check.valid) {
      throw new Error(`Blocked unsafe provider endpoint: ${check.reason}`);
    }
    const resp = await fetch(check.normalized!, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: route.model || provider.model,
        messages: [
          { role: 'system', content: options.systemInstruction },
          { role: 'user', content: options.prompt },
        ],
      }),
    });
    if (!resp.ok) {
      throw new Error(`Custom provider returned HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const out = data.choices?.[0]?.message?.content ?? '';
    recordUsage(options.feature, options.prompt.length, out.length);
    return {
      text: out,
      modelUsed: route.model || provider.model,
      providerName: provider.name,
    };
  }

  // Default: Server-side @google/genai SDK with gemini-4-hydrogen
  const ai = getGeminiClient();
  const model = 'gemini-4-hydrogen';

  const contents = options.inlineAudioOrImage
    ? {
        parts: [
          { inlineData: options.inlineAudioOrImage },
          { text: options.prompt },
        ],
      }
    : options.prompt;

  const response = await ai.models.generateContent({
    model,
    contents,
    config: {
      systemInstruction: options.systemInstruction,
      ...(options.jsonSchema
        ? {
            responseMimeType: 'application/json',
            responseSchema: options.jsonSchema,
          }
        : {}),
    },
  });

  const text = (response.text ?? '').trim();
  recordUsage(options.feature, options.prompt.length, text.length);
  return { text, modelUsed: model, providerName: provider.name };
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
