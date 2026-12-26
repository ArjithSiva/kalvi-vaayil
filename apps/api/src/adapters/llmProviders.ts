import {
  LlmError,
  type LlmGenerateRequest,
  type LlmGenerateResponse,
  type LlmModelInfo,
  type LlmProviderPort,
} from '../ports/llm.js';

const NON_CHAT_RE =
  /(whisper|tts|audio|speech|embed|guard|moderation|vision-only|image|video|rerank|imagen|veo|lyria|robotics|computer-use|transcribe|live|omni|deep-research|aqa|orpheus)/i;

const LIST_TIMEOUT_MS = 10_000;
const GENERATE_TIMEOUT_MS = 25_000;
/** Thinking models spend output tokens before answering, so give them room. */
const MIN_GEMINI_OUTPUT_TOKENS = 2048;

async function timedFetch(url: string | URL, init: RequestInit, ms: number): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(ms) });
  } catch (err) {
    const timedOut = err instanceof Error && /Timeout|Abort/i.test(err.name);
    throw new LlmError(
      0,
      timedOut ? 'TIMEOUT' : 'SERVER_ERROR',
      timedOut ? 'The AI provider timed out' : 'Could not reach the AI provider',
    );
  }
}

function classifyHttpError(
  status: number,
  body: string,
  retryAfterHeader: string | null,
): LlmError {
  const retryAfter = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined;
  if (status === 429) {
    return new LlmError(
      status,
      'RATE_LIMIT',
      body || 'Rate limited',
      Number.isFinite(retryAfter) ? retryAfter : 60,
    );
  }
  if (
    status === 404 ||
    /decommission|model.*not.*found|model.*(not|no longer).*(support|available)/i.test(body)
  ) {
    return new LlmError(status, 'MODEL_NOT_FOUND', body || 'Model not found');
  }
  if (status === 413 || /context.*length|too.*many.*tokens/i.test(body)) {
    return new LlmError(status, 'CONTEXT_OVERFLOW', body || 'Context overflow');
  }
  if (status === 401 || status === 403 || /api[ _-]?key/i.test(body)) {
    return new LlmError(status, 'AUTH_ERROR', body || 'API key rejected');
  }
  if (status >= 400 && status < 500) {
    return new LlmError(status, 'CONTENT_ERROR', body || 'Request rejected');
  }
  return new LlmError(status, 'SERVER_ERROR', body || 'Provider error');
}

export class GroqProvider implements LlmProviderPort {
  readonly name = 'groq' as const;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://api.groq.com/openai/v1',
  ) {}

  async listModels(): Promise<LlmModelInfo[]> {
    const res = await timedFetch(
      `${this.baseUrl}/models`,
      { headers: { Authorization: `Bearer ${this.apiKey}` } },
      LIST_TIMEOUT_MS,
    );
    if (!res.ok) {
      throw classifyHttpError(res.status, await res.text(), res.headers.get('retry-after'));
    }
    const json = (await res.json()) as {
      data?: Array<{ id: string; context_window?: number; active?: boolean }>;
    };
    return (json.data ?? [])
      .filter((m) => m.active !== false && !NON_CHAT_RE.test(m.id))
      .map((m) => ({
        provider: 'groq',
        id: m.id,
        label: m.id,
        contextWindow: m.context_window ?? 8192,
        kind: 'chat',
      }));
  }

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    const res = await timedFetch(
      `${this.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          temperature: request.temperature ?? 0.2,
          max_tokens: request.maxTokens ?? 1024,
        }),
        signal: request.signal,
      },
      GENERATE_TIMEOUT_MS,
    );
    if (!res.ok) {
      throw classifyHttpError(res.status, await res.text(), res.headers.get('retry-after'));
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content ?? '';
    if (!content.trim()) {
      throw new LlmError(502, 'EMPTY_RESPONSE', 'The model returned an empty reply');
    }
    return {
      text: content,
      model: request.model,
      provider: 'groq',
    };
  }
}

export class GeminiProvider implements LlmProviderPort {
  readonly name = 'gemini' as const;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://generativelanguage.googleapis.com/v1beta',
  ) {}

  async listModels(): Promise<LlmModelInfo[]> {
    const models: LlmModelInfo[] = [];
    let pageToken: string | undefined;

    do {
      const url = new URL(`${this.baseUrl}/models`);
      url.searchParams.set('pageSize', '100');
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const res = await timedFetch(
        url,
        { headers: { 'x-goog-api-key': this.apiKey } },
        LIST_TIMEOUT_MS,
      );
      if (!res.ok) {
        throw classifyHttpError(res.status, await res.text(), res.headers.get('retry-after'));
      }
      const json = (await res.json()) as {
        models?: Array<{
          name: string;
          displayName?: string;
          inputTokenLimit?: number;
          supportedGenerationMethods?: string[];
        }>;
        nextPageToken?: string;
      };

      for (const m of json.models ?? []) {
        const supportsChat = m.supportedGenerationMethods?.includes('generateContent');
        const id = m.name.replace(/^models\//, '');
        if (supportsChat && !NON_CHAT_RE.test(id)) {
          models.push({
            provider: 'gemini',
            id,
            label: m.displayName ?? id,
            contextWindow: m.inputTokenLimit ?? 32_768,
            kind: 'chat',
          });
        }
      }
      pageToken = json.nextPageToken;
    } while (pageToken);

    return models;
  }

  async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
    const systemMsg = request.messages.find((m) => m.role === 'system')?.content;
    const contents = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const url = `${this.baseUrl}/models/${encodeURIComponent(request.model)}:generateContent`;
    const res = await timedFetch(
      url,
      {
        method: 'POST',
        // Header, not ?key=, so the key never appears in proxy or access logs.
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify({
          ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
          contents,
          generationConfig: {
            temperature: request.temperature ?? 0.2,
            maxOutputTokens: Math.max(request.maxTokens ?? 1024, MIN_GEMINI_OUTPUT_TOKENS),
          },
        }),
        signal: request.signal,
      },
      GENERATE_TIMEOUT_MS,
    );
    if (!res.ok) {
      throw classifyHttpError(res.status, await res.text(), res.headers.get('retry-after'));
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text.trim()) {
      throw new LlmError(502, 'EMPTY_RESPONSE', 'The model returned an empty reply');
    }
    return { text, model: request.model, provider: 'gemini' };
  }
}
