export type LlmProviderName = 'groq' | 'gemini';

export interface LlmModelInfo {
  provider: LlmProviderName;
  id: string;
  label: string;
  contextWindow: number;
  kind: 'chat';
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmGenerateRequest {
  model: string;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmGenerateResponse {
  text: string;
  model: string;
  provider: LlmProviderName;
}

export class LlmError extends Error {
  constructor(
    public readonly status: number,
    public readonly code:
      | 'RATE_LIMIT'
      | 'MODEL_NOT_FOUND'
      | 'CONTEXT_OVERFLOW'
      | 'SERVER_ERROR'
      | 'CONTENT_ERROR'
      | 'AUTH_ERROR'
      | 'EMPTY_RESPONSE'
      | 'TIMEOUT',
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export interface LlmProviderPort {
  readonly name: LlmProviderName;
  listModels(): Promise<LlmModelInfo[]>;
  generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse>;
}
