import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { Language, OrganizerStatus, UserRole } from '@kalvi/contracts';

export interface UserDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  email: string;
  passwordHash: string;
  name: string;
  username: string;
  usernameUpdatedAt: Date | null;
  role: UserRole;
  organizerRequestStatus: OrganizerStatus;
  emailVerified: boolean;
  mustChangePassword: boolean;
  phone: string;
  bio: string;
  portfolioPublic: boolean;
  degree: string;
  qualifications: string[];
  interests: string[];
  socialLinks: {
    linkedin: string;
    twitter: string;
    website: string;
  };
  avatarPublicId: string | null;
  language: Language;
  darkMode: boolean;
  deletedAt: Date | null;
  anonymisedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    usernameUpdatedAt: { type: Date, default: null },
    role: { type: String, enum: ['admin', 'organizer', 'participant'], default: 'participant' },
    organizerRequestStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
    },
    emailVerified: { type: Boolean, default: false },
    mustChangePassword: { type: Boolean, default: false },
    phone: { type: String, default: '' },
    bio: { type: String, default: '' },
    portfolioPublic: { type: Boolean, default: false },
    degree: { type: String, default: '' },
    qualifications: [{ type: String }],
    interests: [{ type: String }],
    socialLinks: {
      linkedin: { type: String, default: '' },
      twitter: { type: String, default: '' },
      website: { type: String, default: '' },
    },
    avatarPublicId: { type: String, default: null },
    language: { type: String, enum: ['en', 'ta'], default: 'en' },
    darkMode: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    anonymisedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

userSchema.index({ orgId: 1, role: 1, deletedAt: 1 });

export const UserModel: Model<UserDoc> =
  mongoose.models.User ?? mongoose.model<UserDoc>('User', userSchema);

export interface VerificationTokenDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  purpose: 'password_reset' | 'email_verify' | 'email_change';
  tokenHash: string;
  targetEmail?: string;
  expiresAt: Date;
  usedAt: Date | null;
}

const verificationTokenSchema = new Schema<VerificationTokenDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: {
      type: String,
      enum: ['password_reset', 'email_verify', 'email_change'],
      required: true,
    },
    tokenHash: { type: String, required: true, unique: true },
    targetEmail: { type: String, lowercase: true, trim: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

export const VerificationTokenModel: Model<VerificationTokenDoc> =
  mongoose.models.VerificationToken ??
  mongoose.model<VerificationTokenDoc>('VerificationToken', verificationTokenSchema);
