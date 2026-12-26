import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { LiveMode, WorkshopMode, WorkshopStatus } from '@kalvi/contracts';

export interface OrganizerSettingsDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  userId: Types.ObjectId;
  isActive: boolean;
  canHostPhysicalEvents: boolean;
  maxWorkshopsPerWeek: number;
  maxPhysicalEventsPerMonth: number;
  maxOnlineEventsPerMonth: number;
  maxWorkshopsLimit: number;
  maxParticipantsPerWorkshop: number;
  rating: number;
  totalRatings: number;
}

const organizerSettingsSchema = new Schema<OrganizerSettingsDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    isActive: { type: Boolean, default: true },
    canHostPhysicalEvents: { type: Boolean, default: false },
    maxWorkshopsPerWeek: { type: Number, default: 5 },
    maxPhysicalEventsPerMonth: { type: Number, default: 4 },
    maxOnlineEventsPerMonth: { type: Number, default: 10 },
    maxWorkshopsLimit: { type: Number, default: 20 },
    maxParticipantsPerWorkshop: { type: Number, default: 200 },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    totalRatings: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, versionKey: 'v' },
);

export const OrganizerSettingsModel: Model<OrganizerSettingsDoc> =
  mongoose.models.OrganizerSettings ??
  mongoose.model<OrganizerSettingsDoc>('OrganizerSettings', organizerSettingsSchema);

export interface WorkshopDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  organizerId: Types.ObjectId;
  title: string;
  description: string;
  topics: string[];
  mode: WorkshopMode;
  venue: string;
  capacity: number;
  confirmedCount: number;
  status: WorkshopStatus;
  startDate: Date | null;
  endDate: Date | null;
  durationDays: number;
  totalClassesCount: number;
  liveMode: LiveMode;
  attendanceThresholdPct: number;
  liveScheduledMinutes: number | null;
  averageRating: number;
  totalRatings: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const workshopSchema = new Schema<WorkshopDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true, index: true },
    organizerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    topics: [{ type: String }],
    mode: { type: String, enum: ['online', 'physical', 'hybrid'], default: 'online' },
    venue: { type: String, default: '' },
    capacity: { type: Number, required: true, min: 1 },
    confirmedCount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['draft', 'published', 'completed', 'cancelled'],
      default: 'draft',
      index: true,
    },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    durationDays: { type: Number, default: 1, min: 1 },
    totalClassesCount: { type: Number, default: 1, min: 1 },
    liveMode: { type: String, enum: ['external_link', 'livekit'], default: 'external_link' },
    attendanceThresholdPct: { type: Number, default: 70, min: 10, max: 100 },
    liveScheduledMinutes: { type: Number, default: null, min: 5, max: 720 },
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    totalRatings: { type: Number, default: 0, min: 0 },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

workshopSchema.index({ orgId: 1, status: 1, startDate: 1 });
workshopSchema.index({ organizerId: 1, createdAt: -1 });
workshopSchema.index({ status: 1, deletedAt: 1, createdAt: -1 });

export const WorkshopModel: Model<WorkshopDoc> =
  mongoose.models.Workshop ?? mongoose.model<WorkshopDoc>('Workshop', workshopSchema);

export interface SessionDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId;
  title: string;
  description: string;
  date: Date;
  startTime: Date;
  endTime: Date;
  meetingLink: string;
  attendanceMode: 'manual' | 'qr' | 'csv';
  deletedAt: Date | null;
}

const sessionSchema = new Schema<SessionDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    date: { type: Date, required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    meetingLink: { type: String, default: '' },
    attendanceMode: { type: String, enum: ['manual', 'qr', 'csv'], default: 'manual' },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

sessionSchema.index({ workshopId: 1, startTime: 1 });

export const SessionModel: Model<SessionDoc> =
  mongoose.models.Session ?? mongoose.model<SessionDoc>('Session', sessionSchema);
