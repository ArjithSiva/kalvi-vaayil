import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { RegistrationMode } from '@kalvi/contracts';

export interface RegistrationDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  userId: Types.ObjectId;
  workshopId: Types.ObjectId;
  status: 'confirmed' | 'cancelled';
  mode: RegistrationMode;
  registeredAt: Date;
}

const registrationSchema = new Schema<RegistrationDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    status: { type: String, enum: ['confirmed', 'cancelled'], default: 'confirmed' },
    mode: { type: String, enum: ['online', 'physical', 'both'], default: 'online' },
    registeredAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, versionKey: 'v' },
);

registrationSchema.index({ userId: 1, workshopId: 1 }, { unique: true });
registrationSchema.index({ userId: 1, status: 1, registeredAt: -1 });
registrationSchema.index({ workshopId: 1, status: 1 });

export const RegistrationModel: Model<RegistrationDoc> =
  mongoose.models.Registration ??
  mongoose.model<RegistrationDoc>('Registration', registrationSchema);

export interface WaitlistDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  userId: Types.ObjectId;
  workshopId: Types.ObjectId;
  preferredMode: RegistrationMode;
  position: number;
}

const waitlistSchema = new Schema<WaitlistDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    preferredMode: { type: String, enum: ['online', 'physical', 'both'], default: 'online' },
    position: { type: Number, required: true },
  },
  { timestamps: true, versionKey: 'v' },
);

waitlistSchema.index({ workshopId: 1, userId: 1 }, { unique: true });
waitlistSchema.index({ workshopId: 1, position: 1 });

export const WaitlistModel: Model<WaitlistDoc> =
  mongoose.models.Waitlist ?? mongoose.model<WaitlistDoc>('Waitlist', waitlistSchema);
