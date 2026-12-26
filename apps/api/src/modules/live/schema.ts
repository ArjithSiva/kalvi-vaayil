import mongoose, { Schema, type Model, type Types } from 'mongoose';

export type LiveIntervalSource = 'webhook' | 'heartbeat';

export interface LiveIntervalDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId;
  sessionId: Types.ObjectId;
  userId: Types.ObjectId;
  roomName: string;
  joinedAt: Date;
  leftAt: Date | null;
  lastSeenAt: Date;
  source: LiveIntervalSource;
}

const liveIntervalSchema = new Schema<LiveIntervalDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'Session', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    roomName: { type: String, required: true },
    joinedAt: { type: Date, required: true },
    leftAt: { type: Date, default: null },
    lastSeenAt: { type: Date, required: true },
    source: { type: String, enum: ['webhook', 'heartbeat'], required: true },
  },
  { timestamps: true, versionKey: 'v' },
);

liveIntervalSchema.index({ workshopId: 1, sessionId: 1, userId: 1, joinedAt: 1 });
liveIntervalSchema.index({ roomName: 1, userId: 1, leftAt: 1 });

export const LiveIntervalModel: Model<LiveIntervalDoc> =
  mongoose.models.LiveInterval ??
  mongoose.model<LiveIntervalDoc>('LiveInterval', liveIntervalSchema);

export interface LiveWebhookEventDoc {
  eventId: string;
  eventType: string;
  receivedAt: Date;
}

const liveWebhookEventSchema = new Schema<LiveWebhookEventDoc>(
  {
    eventId: { type: String, required: true, unique: true },
    eventType: { type: String, required: true },
    receivedAt: { type: Date, default: () => new Date(), expires: 30 * 86_400 },
  },
  { versionKey: false },
);

export const LiveWebhookEventModel: Model<LiveWebhookEventDoc> =
  mongoose.models.LiveWebhookEvent ??
  mongoose.model<LiveWebhookEventDoc>('LiveWebhookEvent', liveWebhookEventSchema);
