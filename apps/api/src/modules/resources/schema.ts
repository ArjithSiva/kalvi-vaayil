import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface ResourceDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId;
  type: 'pdf' | 'doc' | 'link';
  title: string;
  description: string;
  filePublicId: string | null;
  externalUrl: string;
  extractedText: string;
  uploadedBy: Types.ObjectId;
  targetAudience: 'online' | 'physical' | 'all';
  deletedAt: Date | null;
}

const resourceSchema = new Schema<ResourceDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true, index: true },
    type: { type: String, enum: ['pdf', 'doc', 'link'], required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    filePublicId: { type: String, default: null },
    externalUrl: { type: String, default: '' },
    extractedText: { type: String, default: '' },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetAudience: { type: String, enum: ['online', 'physical', 'all'], default: 'all' },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

export const ResourceModel: Model<ResourceDoc> =
  mongoose.models.Resource ?? mongoose.model<ResourceDoc>('Resource', resourceSchema);

export interface AssignmentDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId;
  title: string;
  description: string;
  dueDate: Date | null;
  maxScore: number;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const assignmentSchema = new Schema<AssignmentDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    dueDate: { type: Date, default: null },
    maxScore: { type: Number, default: 100, min: 1 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

export const AssignmentModel: Model<AssignmentDoc> =
  mongoose.models.Assignment ?? mongoose.model<AssignmentDoc>('Assignment', assignmentSchema);

export interface AssignmentSubmissionDoc {
  assignmentId: Types.ObjectId;
  workshopId: Types.ObjectId;
  userId: Types.ObjectId;
  content: string;
  filePublicId: string | null;
  fileName: string;
  score: number | null;
  feedback: string;
  gradedBy: Types.ObjectId | null;
  gradedAt: Date | null;
  submittedAt: Date;
}

const assignmentSubmissionSchema = new Schema<AssignmentSubmissionDoc>(
  {
    assignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: { type: String, default: '' },
    filePublicId: { type: String, default: null },
    fileName: { type: String, default: '' },
    score: { type: Number, default: null },
    feedback: { type: String, default: '' },
    gradedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    gradedAt: { type: Date, default: null },
    submittedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, versionKey: 'v' },
);

assignmentSubmissionSchema.index({ assignmentId: 1, userId: 1 }, { unique: true });

export const AssignmentSubmissionModel: Model<AssignmentSubmissionDoc> =
  mongoose.models.AssignmentSubmission ??
  mongoose.model<AssignmentSubmissionDoc>('AssignmentSubmission', assignmentSubmissionSchema);
