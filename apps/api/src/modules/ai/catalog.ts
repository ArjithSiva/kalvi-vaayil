import mongoose, { Schema, type Model } from 'mongoose';
import type { LlmProviderName, LlmProviderPort } from '../../ports/llm.js';

export interface AiModelDoc {
  provider: LlmProviderName;
  modelId: string;
  label: string;
  contextWindow: number;
  kind: 'chat';
  firstSeenAt: Date;
  lastSeenAt: Date;
  missedRefreshes: number;
  available: boolean;
  /** Result of the last real inference call or manual probe. */
  status: 'untested' | 'working' | 'failing';
  lastCheckedAt: Date | null;
  lastError: string;
}

const aiModelSchema = new Schema<AiModelDoc>(
  {
    provider: { type: String, enum: ['groq', 'gemini'], required: true },
    modelId: { type: String, required: true },
    label: { type: String, required: true },
    contextWindow: { type: Number, default: 8192 },
    kind: { type: String, enum: ['chat'], default: 'chat' },
    firstSeenAt: { type: Date, default: () => new Date() },
    lastSeenAt: { type: Date, default: () => new Date() },
    missedRefreshes: { type: Number, default: 0 },
    available: { type: Boolean, default: true },
    status: { type: String, enum: ['untested', 'working', 'failing'], default: 'untested' },
    lastCheckedAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
  },
  { timestamps: true, versionKey: 'v' },
);

aiModelSchema.index({ provider: 1, modelId: 1 }, { unique: true });

export const AiModelModel: Model<AiModelDoc> =
  mongoose.models.AiModel ?? mongoose.model<AiModelDoc>('AiModel', aiModelSchema);

const NEW_MODEL_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export async function refreshProviderCatalog(
  provider: LlmProviderPort,
  now: Date = new Date(),
): Promise<{ seen: number; retired: number }> {
  const live = await provider.listModels();
  const seenIds = new Set<string>();

  for (const model of live) {
    seenIds.add(model.id);
    await AiModelModel.findOneAndUpdate(
      { provider: provider.name, modelId: model.id },
      {
        $set: {
          label: model.label,
          contextWindow: model.contextWindow,
          lastSeenAt: now,
          missedRefreshes: 0,
          available: true,
        },
        $setOnInsert: {
          firstSeenAt: now,
          kind: 'chat',
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }

  // Two consecutive missed refreshes -> available: false
  const existing = await AiModelModel.find({ provider: provider.name, available: true });
  let retired = 0;
  for (const doc of existing) {
    if (!seenIds.has(doc.modelId)) {
      const missed = doc.missedRefreshes + 1;
      const available = missed < 2;
      if (!available) retired += 1;
      await AiModelModel.findByIdAndUpdate(doc._id, {
        $set: { missedRefreshes: missed, available },
      });
    }
  }

  return { seen: live.length, retired };
}

export async function listAvailableModels(now: Date = new Date()) {
  const docs = await AiModelModel.find({ available: true }).sort({
    provider: 1,
    contextWindow: -1,
  });
  return docs.map((d) => ({
    provider: d.provider,
    id: d.modelId,
    label: d.label,
    contextWindow: d.contextWindow,
    isNew: now.getTime() - d.firstSeenAt.getTime() < NEW_MODEL_WINDOW_MS,
    lastSeenAt: d.lastSeenAt.toISOString(),
    status: d.status ?? 'untested',
    lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
    lastError: d.lastError ?? '',
  }));
}

/** Provider errors can echo request details; keep them short and strip anything key-shaped. */
export function sanitizeProviderError(message: string): string {
  return message
    .replace(/(AIza|gsk_|AQ\.)[A-Za-z0-9_\-.]{8,}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
}

export async function recordModelOutcome(
  provider: LlmProviderName,
  modelId: string,
  error: string | null,
): Promise<void> {
  await AiModelModel.updateOne(
    { provider, modelId },
    {
      $set: {
        status: error === null ? 'working' : 'failing',
        lastCheckedAt: new Date(),
        lastError: error === null ? '' : sanitizeProviderError(error),
      },
    },
  );
}

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 60_000;
const lastAttempt = new Map<LlmProviderName, number>();

/**
 * Fills and refreshes the catalog on demand. Without this a fresh database has no models and
 * every AI request fails until an admin refreshes by hand.
 */
export async function ensureCatalog(providers: LlmProviderPort[]): Promise<void> {
  await Promise.all(
    providers.map(async (provider) => {
      const newest = await AiModelModel.findOne({ provider: provider.name, available: true })
        .sort({ lastSeenAt: -1 })
        .select('lastSeenAt');
      if (newest && Date.now() - newest.lastSeenAt.getTime() < CATALOG_TTL_MS) return;
      if (Date.now() - (lastAttempt.get(provider.name) ?? 0) < RETRY_AFTER_FAILURE_MS) return;
      lastAttempt.set(provider.name, Date.now());
      await refreshProviderCatalog(provider).catch(() => undefined);
    }),
  );
}

/** Sends a tiny real request to find out whether this key can actually use a model. */
export async function probeModel(
  provider: LlmProviderPort,
  modelId: string,
): Promise<{ ok: boolean; error: string; latencyMs: number }> {
  const started = Date.now();
  try {
    await provider.generate({
      model: modelId,
      messages: [{ role: 'user', content: 'Reply with the single word ok.' }],
      maxTokens: 64,
    });
    await recordModelOutcome(provider.name, modelId, null);
    return { ok: true, error: '', latencyMs: Date.now() - started };
  } catch (err) {
    const error = sanitizeProviderError(err instanceof Error ? err.message : 'failed');
    await recordModelOutcome(provider.name, modelId, error);
    return { ok: false, error, latencyMs: Date.now() - started };
  }
}

/** Order hints only: a model is used only if the live catalog lists it. */
const PREFERRED: Record<LlmProviderName, string[]> = {
  groq: ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
  gemini: [
    'gemini-flash-latest',
    'gemini-flash-lite-latest',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ],
};

/** Working models first, then preferred ones, then flash-class, with known failures last. */
export function rankModels<T extends { provider: LlmProviderName; id: string; status?: string }>(
  models: T[],
): T[] {
  const score = (m: T) => {
    const hint = PREFERRED[m.provider].indexOf(m.id);
    const status = m.status === 'working' ? 0 : m.status === 'failing' ? 2 : 1;
    const preference = hint >= 0 ? hint : /flash|instant|gpt-oss|qwen/i.test(m.id) ? 50 : 100;
    return status * 1000 + preference;
  };
  return [...models].sort((a, b) => score(a) - score(b));
}
