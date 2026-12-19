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
  }));
}
