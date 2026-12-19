import mongoose, { Schema, type Model } from 'mongoose';
import type { JobQueuePort, JobRecord } from '../ports/jobQueue.js';

interface JobDoc {
  type: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'processing' | 'completed' | 'dead_letter';
  attempts: number;
  maxAttempts: number;
  runAt: Date;
  lockedUntil: Date | null;
  lockedBy: string | null;
  lastError?: string;
}

const jobSchema = new Schema<JobDoc>(
  {
    type: { type: String, required: true, index: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'dead_letter'],
      default: 'pending',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    runAt: { type: Date, default: () => new Date(), index: true },
    lockedUntil: { type: Date, default: null },
    lockedBy: { type: String, default: null },
    lastError: { type: String },
  },
  { timestamps: true, versionKey: 'v' },
);

jobSchema.index({ status: 1, runAt: 1, type: 1 });

export const JobModel: Model<JobDoc> =
  mongoose.models.Job ?? mongoose.model<JobDoc>('Job', jobSchema);

export class MongoJobQueueAdapter implements JobQueuePort {
  async enqueue(
    type: string,
    payload: Record<string, unknown>,
    options?: { maxAttempts?: number; delayMs?: number },
  ): Promise<string> {
    const doc = await JobModel.create({
      type,
      payload,
      maxAttempts: options?.maxAttempts ?? 5,
      runAt: new Date(Date.now() + (options?.delayMs ?? 0)),
    });
    return doc._id.toString();
  }

  async claimNext(workerId: string, types?: string[], leaseMs = 30_000): Promise<JobRecord | null> {
    const now = new Date();
    const filter: Record<string, unknown> = {
      $or: [
        { status: 'pending', runAt: { $lte: now } },
        { status: 'processing', lockedUntil: { $lt: now } },
      ],
    };
    if (types && types.length > 0) {
      filter.type = { $in: types };
    }

    const doc = await JobModel.findOneAndUpdate(
      filter,
      {
        $set: {
          status: 'processing',
          lockedBy: workerId,
          lockedUntil: new Date(now.getTime() + leaseMs),
        },
        $inc: { attempts: 1 },
      },
      { sort: { runAt: 1 }, returnDocument: 'after' },
    );

    if (!doc) return null;
    return {
      id: doc._id.toString(),
      type: doc.type,
      payload: doc.payload,
      status: doc.status,
      attempts: doc.attempts,
      maxAttempts: doc.maxAttempts,
      runAt: doc.runAt,
      lastError: doc.lastError,
    };
  }

  async complete(jobId: string): Promise<void> {
    await JobModel.findByIdAndUpdate(jobId, {
      $set: { status: 'completed', lockedBy: null, lockedUntil: null },
    });
  }

  async fail(jobId: string, errorMessage: string): Promise<void> {
    const doc = await JobModel.findById(jobId);
    if (!doc) return;
    const isDead = doc.attempts >= doc.maxAttempts;
    const backoffMs = Math.min(60_000 * 2 ** Math.max(0, doc.attempts - 1), 30 * 60_000);
    await JobModel.findByIdAndUpdate(jobId, {
      $set: {
        status: isDead ? 'dead_letter' : 'pending',
        lastError: errorMessage.slice(0, 500),
        lockedBy: null,
        lockedUntil: null,
        runAt: isDead ? doc.runAt : new Date(Date.now() + backoffMs),
      },
    });
  }
}
