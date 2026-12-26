import type { KeyValuePort } from '../../ports/keyValue.js';
import {
  LlmError,
  type LlmGenerateResponse,
  type LlmMessage,
  type LlmProviderName,
  type LlmProviderPort,
} from '../../ports/llm.js';

export interface FailoverTarget {
  provider: LlmProviderName;
  model: string;
}

interface CircuitState {
  failures: number;
  openUntil: number;
  openCount: number;
}

const FAILURE_THRESHOLD = 3;
const BASE_OPEN_MS = 60_000;
const MAX_OPEN_MS = 10 * 60_000;

export class AiFailoverOrchestrator {
  private readonly providers: Map<LlmProviderName, LlmProviderPort>;

  constructor(
    providers: LlmProviderPort[],
    private readonly kv: KeyValuePort,
    private readonly onModelNotFound?: (provider: LlmProviderName) => Promise<void>,
    private readonly onOutcome?: (target: FailoverTarget, error: string | null) => Promise<void>,
  ) {
    this.providers = new Map(providers.map((p) => [p.name, p]));
  }

  private circuitKey(target: FailoverTarget): string {
    return `ai:cb:${target.provider}:${target.model}`;
  }

  private async isOpen(target: FailoverTarget): Promise<boolean> {
    const raw = await this.kv.get(this.circuitKey(target));
    if (!raw) return false;
    const state = JSON.parse(raw) as CircuitState;
    return state.openUntil > Date.now();
  }

  private async recordFailure(target: FailoverTarget, retryAfterSeconds?: number): Promise<void> {
    const key = this.circuitKey(target);
    const raw = await this.kv.get(key);
    const state: CircuitState = raw
      ? (JSON.parse(raw) as CircuitState)
      : { failures: 0, openUntil: 0, openCount: 0 };
    state.failures += 1;
    if (retryAfterSeconds) {
      state.openUntil = Date.now() + Math.min(retryAfterSeconds * 1000, MAX_OPEN_MS);
    } else if (state.failures >= FAILURE_THRESHOLD) {
      const duration = Math.min(BASE_OPEN_MS * 2 ** state.openCount, MAX_OPEN_MS);
      state.openUntil = Date.now() + duration;
      state.openCount += 1;
      state.failures = 0;
    }
    await this.kv.set(key, JSON.stringify(state), Math.ceil(MAX_OPEN_MS / 1000));
  }

  private async recordSuccess(target: FailoverTarget): Promise<void> {
    await this.kv.del(this.circuitKey(target));
  }

  async generate(
    chain: FailoverTarget[],
    messages: LlmMessage[],
    options?: { temperature?: number; maxTokens?: number },
  ): Promise<LlmGenerateResponse & { failedOver: boolean }> {
    let lastError: unknown;
    let attempted = 0;

    for (const target of chain) {
      const provider = this.providers.get(target.provider);
      if (!provider) continue;
      if (await this.isOpen(target)) continue;

      attempted += 1;
      try {
        const res = await provider.generate({
          model: target.model,
          messages,
          temperature: options?.temperature ?? 0.2,
          maxTokens: options?.maxTokens ?? 1024,
        });
        await this.recordSuccess(target);
        await this.onOutcome?.(target, null)?.catch(() => undefined);
        return { ...res, failedOver: attempted > 1 };
      } catch (err) {
        lastError = err;
        await this.onOutcome?.(target, err instanceof Error ? err.message : 'failed')?.catch(
          () => undefined,
        );

        // A rejected request would be rejected everywhere, so stop. A bad key, a retired model
        // or an empty reply is specific to one target, so those move on to the next.
        if (err instanceof LlmError && err.code === 'CONTENT_ERROR') {
          throw err;
        }
        if (err instanceof LlmError && err.code === 'MODEL_NOT_FOUND' && this.onModelNotFound) {
          await this.onModelNotFound(target.provider).catch(() => undefined);
        }
        await this.recordFailure(
          target,
          err instanceof LlmError ? err.retryAfterSeconds : undefined,
        );
      }
    }

    throw lastError ?? new LlmError(503, 'SERVER_ERROR', 'All AI providers are unavailable');
  }
}
