import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface OrgDoc {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  isDefault: boolean;
  deletedAt: Date | null;
}

const orgSchema = new Schema<OrgDoc>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    isDefault: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

export const OrgModel: Model<OrgDoc> =
  mongoose.models.Org ?? mongoose.model<OrgDoc>('Org', orgSchema);

export async function ensureDefaultOrg(): Promise<OrgDoc> {
  const existing = await OrgModel.findOne({ slug: 'kalvi-vaayil' });
  if (existing) return existing;
  return OrgModel.create({
    name: 'Kalvi Vaayil',
    slug: 'kalvi-vaayil',
    isDefault: true,
  });
}
