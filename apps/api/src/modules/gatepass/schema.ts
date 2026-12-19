import crypto from 'node:crypto';
import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface GatePassDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  registrationId: Types.ObjectId;
  workshopId: Types.ObjectId;
  userId: Types.ObjectId;
  code: string;
  scannedAt: Date | null;
  isValid: boolean;
}

const gatePassSchema = new Schema<GatePassDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    registrationId: {
      type: Schema.Types.ObjectId,
      ref: 'Registration',
      required: true,
      unique: true,
    },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    code: { type: String, required: true, unique: true },
    scannedAt: { type: Date, default: null },
    isValid: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: 'v' },
);

gatePassSchema.index({ workshopId: 1, userId: 1 });

export const GatePassModel: Model<GatePassDoc> =
  mongoose.models.GatePass ?? mongoose.model<GatePassDoc>('GatePass', gatePassSchema);

export function signGatePassCode(code: string, secret: string): string {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`gp:${code}`)
    .digest('base64url')
    .slice(0, 22);
  return `${code}.${sig}`;
}

export function verifyGatePassToken(token: string, secret: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [code, sig] = parts;
  if (!code || !sig) return null;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`gp:${code}`)
    .digest('base64url')
    .slice(0, 22);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? code : null;
}
