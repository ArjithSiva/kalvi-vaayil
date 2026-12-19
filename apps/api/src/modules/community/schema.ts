import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface CommunityPostDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId | null;
  authorId: Types.ObjectId;
  parentPostId: Types.ObjectId | null;
  type: 'question' | 'discussion' | 'announcement';
  content: string;
  pinned: boolean;
  acceptedAnswerId: Types.ObjectId | null;
  helpfulUserIds: Types.ObjectId[];
  editedAt: Date | null;
  deletedAt: Date | null;
}

const communityPostSchema = new Schema<CommunityPostDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', default: null },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    parentPostId: { type: Schema.Types.ObjectId, ref: 'CommunityPost', default: null },
    type: { type: String, enum: ['question', 'discussion', 'announcement'], default: 'question' },
    content: { type: String, required: true, maxlength: 4000 },
    pinned: { type: Boolean, default: false },
    acceptedAnswerId: { type: Schema.Types.ObjectId, ref: 'CommunityPost', default: null },
    helpfulUserIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

communityPostSchema.index({ workshopId: 1, pinned: -1, createdAt: -1 });
communityPostSchema.index({ parentPostId: 1, createdAt: 1 });
communityPostSchema.index({ parentPostId: 1, deletedAt: 1, pinned: -1, createdAt: -1 });

export const CommunityPostModel: Model<CommunityPostDoc> =
  mongoose.models.CommunityPost ??
  mongoose.model<CommunityPostDoc>('CommunityPost', communityPostSchema);

export interface ReportDoc {
  postId: Types.ObjectId;
  reporterId: Types.ObjectId;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
}

const reportSchema = new Schema<ReportDoc>(
  {
    postId: { type: Schema.Types.ObjectId, ref: 'CommunityPost', required: true, index: true },
    reporterId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true, maxlength: 500 },
    status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open' },
  },
  { timestamps: true, versionKey: 'v' },
);

export const ReportModel: Model<ReportDoc> =
  mongoose.models.Report ?? mongoose.model<ReportDoc>('Report', reportSchema);
