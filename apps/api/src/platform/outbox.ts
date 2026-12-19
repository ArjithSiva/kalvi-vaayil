import mongoose, { Schema, type ClientSession, type Model } from 'mongoose';
import type { JobQueuePort } from '../ports/jobQueue.js';

interface OutboxDoc {
  eventType: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'relayed';
  relayedAt: Date | null;
}

const outboxSchema = new Schema<OutboxDoc>(
  {
    eventType: { type: String, required: true, index: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['pending', 'relayed'], default: 'pending', index: true },
    relayedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

outboxSchema.index({ status: 1, createdAt: 1 });

export const OutboxEventModel: Model<OutboxDoc> =
  mongoose.models.OutboxEvent ?? mongoose.model<OutboxDoc>('OutboxEvent', outboxSchema);

export async function enqueueOutboxEvent(
  eventType: string,
  payload: Record<string, unknown>,
  session?: ClientSession,
): Promise<string> {
  const [doc] = await OutboxEventModel.create(
    [{ eventType, payload, status: 'pending' }],
    session ? { session } : undefined,
  );
  return doc!._id.toString();
}

export async function relayOutboxBatch(queue: JobQueuePort, limit = 50): Promise<number> {
  const events = await OutboxEventModel.find({ status: 'pending' })
    .sort({ createdAt: 1 })
    .limit(limit);

  let relayed = 0;
  for (const event of events) {
    await queue.enqueue(event.eventType, {
      ...event.payload,
      outboxEventId: event._id.toString(),
    });
    await OutboxEventModel.findByIdAndUpdate(event._id, {
      $set: { status: 'relayed', relayedAt: new Date() },
    });
    relayed += 1;
  }
  return relayed;
}
