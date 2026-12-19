import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface AuditLogDoc {
  orgId: Types.ObjectId;
  actorId: Types.ObjectId | null;
  action: string;
  targetType: string;
  targetId: string;
  ip: string;
  metadata: Record<string, unknown>;
}

const auditLogSchema = new Schema<AuditLogDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true, index: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    action: { type: String, required: true, index: true },
    targetType: { type: String, required: true },
    targetId: { type: String, required: true },
    ip: { type: String, default: '' },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, versionKey: 'v' },
);

auditLogSchema.index({ orgId: 1, createdAt: -1 });

export const AuditLogModel: Model<AuditLogDoc> =
  mongoose.models.AuditLog ?? mongoose.model<AuditLogDoc>('AuditLog', auditLogSchema);

export async function recordAudit(entry: AuditLogDoc): Promise<void> {
  await AuditLogModel.create(entry);
}
