import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface AnnouncementDoc {
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId;
  title: string;
  content: string;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const announcementSchema = new Schema<AnnouncementDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true, index: true },
    title: { type: String, required: true, trim: true },
    content: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

export const AnnouncementModel: Model<AnnouncementDoc> =
  mongoose.models.Announcement ??
  mongoose.model<AnnouncementDoc>('Announcement', announcementSchema);

export interface NotificationDoc {
  orgId: Types.ObjectId;
  userId: Types.ObjectId;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
}

const notificationSchema = new Schema<NotificationDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    message: { type: String, default: '' },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: 'v' },
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

export const NotificationModel: Model<NotificationDoc> =
  mongoose.models.Notification ??
  mongoose.model<NotificationDoc>('Notification', notificationSchema);

export interface FeedbackDoc {
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId;
  organizerId: Types.ObjectId;
  userId: Types.ObjectId;
  workshopRating: number;
  organizerRating: number;
  workshopComment: string;
  organizerComment: string;
}

const feedbackSchema = new Schema<FeedbackDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    organizerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    workshopRating: { type: Number, required: true, min: 1, max: 5 },
    organizerRating: { type: Number, required: true, min: 1, max: 5 },
    workshopComment: { type: String, default: '' },
    organizerComment: { type: String, default: '' },
  },
  { timestamps: true, versionKey: 'v' },
);

feedbackSchema.index({ workshopId: 1, userId: 1 }, { unique: true });
feedbackSchema.index({ organizerId: 1 });

export const FeedbackModel: Model<FeedbackDoc> =
  mongoose.models.Feedback ?? mongoose.model<FeedbackDoc>('Feedback', feedbackSchema);
