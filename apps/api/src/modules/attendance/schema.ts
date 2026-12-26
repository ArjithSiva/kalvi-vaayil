import crypto from 'node:crypto';
import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface AttendanceDoc {
  orgId: Types.ObjectId;
  sessionId: Types.ObjectId;
  workshopId: Types.ObjectId;
  userId: Types.ObjectId;
  status: 'present' | 'absent';
  method: 'manual' | 'qr' | 'csv' | 'presence' | 'livekit_auto';
  durationSeconds?: number;
  markedAt: Date;
}

const attendanceSchema = new Schema<AttendanceDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'Session', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['present', 'absent'], default: 'present' },
    method: {
      type: String,
      enum: ['manual', 'qr', 'csv', 'presence', 'livekit_auto'],
      required: true,
    },
    durationSeconds: { type: Number, min: 0 },
    markedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, versionKey: 'v' },
);

attendanceSchema.index({ sessionId: 1, userId: 1 }, { unique: true });
attendanceSchema.index({ workshopId: 1, userId: 1 });

export const AttendanceModel: Model<AttendanceDoc> =
  mongoose.models.Attendance ?? mongoose.model<AttendanceDoc>('Attendance', attendanceSchema);

export interface PresenceChallengeDoc {
  _id: Types.ObjectId;
  sessionId: Types.ObjectId;
  workshopId: Types.ObjectId;
  sequence?: number;
  windowStart: Date;
  windowEnd: Date;
  trigger: 'auto' | 'manual';
}

const presenceChallengeSchema = new Schema<PresenceChallengeDoc>(
  {
    sessionId: { type: Schema.Types.ObjectId, ref: 'Session', required: true, index: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    sequence: { type: Number },
    windowStart: { type: Date, required: true },
    windowEnd: { type: Date, required: true },
    trigger: { type: String, enum: ['auto', 'manual'], default: 'auto' },
  },
  { timestamps: true, versionKey: 'v' },
);

presenceChallengeSchema.index(
  { sessionId: 1, sequence: 1 },
  { unique: true, partialFilterExpression: { sequence: { $type: 'number' } } },
);

export const PresenceChallengeModel: Model<PresenceChallengeDoc> =
  mongoose.models.PresenceChallenge ??
  mongoose.model<PresenceChallengeDoc>('PresenceChallenge', presenceChallengeSchema);

export interface PresenceCheckDoc {
  sessionId: Types.ObjectId;
  userId: Types.ObjectId;
  challengeId: Types.ObjectId;
  confirmedAt: Date;
}

const presenceCheckSchema = new Schema<PresenceCheckDoc>(
  {
    sessionId: { type: Schema.Types.ObjectId, ref: 'Session', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    challengeId: { type: Schema.Types.ObjectId, ref: 'PresenceChallenge', required: true },
    confirmedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, versionKey: 'v' },
);

presenceCheckSchema.index({ challengeId: 1, userId: 1 }, { unique: true });

export const PresenceCheckModel: Model<PresenceCheckDoc> =
  mongoose.models.PresenceCheck ??
  mongoose.model<PresenceCheckDoc>('PresenceCheck', presenceCheckSchema);

const QR_BUCKET_MS = 30_000; // 30-second rotating QR

export function signRotatingQrToken(
  sessionId: string,
  secret: string,
  nowMs = Date.now(),
): {
  token: string;
  expiresAt: string;
} {
  const bucket = Math.floor(nowMs / QR_BUCKET_MS);
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${sessionId}:${bucket}`)
    .digest('base64url');
  return {
    token: `${sessionId}.${bucket}.${sig}`,
    expiresAt: new Date((bucket + 1) * QR_BUCKET_MS).toISOString(),
  };
}

export function verifyRotatingQrToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): { sessionId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [sessionId, bucketStr, sig] = parts;
  if (!sessionId || !bucketStr || !sig) return null;
  const bucket = Number(bucketStr);
  const currentBucket = Math.floor(nowMs / QR_BUCKET_MS);
  // Allow current and immediately preceding bucket for clock skew / scan delay
  if (!Number.isInteger(bucket) || bucket < currentBucket - 1 || bucket > currentBucket) {
    return null;
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${sessionId}:${bucket}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { sessionId };
}

/**
 * Fixed from v1 (presenceController.js#L207): counts PresenceChallenge (not PresenceCheck).
 */
export async function computeMissedChallenges(sessionId: string, userId: string): Promise<number> {
  const [totalChallenges, confirmed] = await Promise.all([
    PresenceChallengeModel.countDocuments({ sessionId }),
    PresenceCheckModel.countDocuments({ sessionId, userId }),
  ]);
  return Math.max(0, totalChallenges - confirmed);
}
