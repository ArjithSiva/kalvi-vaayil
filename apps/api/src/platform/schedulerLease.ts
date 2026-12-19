import mongoose, { Schema, type Model } from 'mongoose';

interface SchedulerLeaseDoc {
  _id: string;
  owner: string;
  expiresAt: Date;
}

const leaseSchema = new Schema<SchedulerLeaseDoc>(
  {
    _id: { type: String, required: true },
    owner: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true, versionKey: 'v' },
);

export const SchedulerLeaseModel: Model<SchedulerLeaseDoc> =
  mongoose.models.SchedulerLease ??
  mongoose.model<SchedulerLeaseDoc>('SchedulerLease', leaseSchema);

/**
 * Atomic TTL-based leader election so N API instances never double-run a job.
 */
export async function tryAcquireLease(
  name: string,
  owner: string,
  ttlMs: number,
  now: Date = new Date(),
): Promise<boolean> {
  const expiresAt = new Date(now.getTime() + ttlMs);
  try {
    const doc = await SchedulerLeaseModel.findOneAndUpdate(
      {
        _id: name,
        $or: [{ expiresAt: { $lte: now } }, { owner }],
      },
      { $set: { owner, expiresAt } },
      { upsert: true, returnDocument: 'after' },
    );
    return doc?.owner === owner;
  } catch (err: unknown) {
    // Duplicate key means another instance won the race right now.
    if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
      return false;
    }
    throw err;
  }
}
