import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface SessionDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  orgId: Types.ObjectId;
  familyId: string;
  refreshTokenHash: string;
  previousRefreshTokenHashes: string[];
  deviceLabel: string;
  ip: string;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
  createdAt: Date;
}

const sessionSchema = new Schema<SessionDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    familyId: { type: String, required: true, index: true },
    refreshTokenHash: { type: String, required: true, unique: true },
    previousRefreshTokenHashes: [{ type: String }],
    deviceLabel: { type: String, default: 'Unknown device' },
    ip: { type: String, default: '' },
    lastUsedAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    revokedAt: { type: Date, default: null },
    revokeReason: { type: String, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

sessionSchema.index({ userId: 1, revokedAt: 1 });

export const SessionModel: Model<SessionDoc> =
  mongoose.models.AuthSession ??
  mongoose.model<SessionDoc>('AuthSession', sessionSchema, 'auth_sessions');
