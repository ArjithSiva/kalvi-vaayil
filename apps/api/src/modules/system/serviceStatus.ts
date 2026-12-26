import mongoose, { Schema, type Model } from 'mongoose';
import { sanitizeProviderError } from '../ai/catalog.js';

export interface ServiceStatusDoc {
  _id: string;
  lastOkAt: Date | null;
  lastError: string;
  lastErrorAt: Date | null;
}

const schema = new Schema<ServiceStatusDoc>(
  {
    _id: { type: String, required: true },
    lastOkAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
    lastErrorAt: { type: Date, default: null },
  },
  { versionKey: false },
);

export const ServiceStatusModel: Model<ServiceStatusDoc> =
  mongoose.models.ServiceStatus ?? mongoose.model<ServiceStatusDoc>('ServiceStatus', schema);

/** Remembers the last success and last failure of an outside service. Never throws. */
export async function recordService(service: string, error: string | null): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  await ServiceStatusModel.updateOne(
    { _id: service },
    {
      $set:
        error === null
          ? { lastOkAt: new Date() }
          : { lastError: sanitizeProviderError(error), lastErrorAt: new Date() },
    },
    { upsert: true },
  ).catch(() => undefined);
}

/** Wraps an async call so its outcome shows up on the admin health panel. */
export async function tracked<T>(service: string, run: () => Promise<T>): Promise<T> {
  try {
    const out = await run();
    await recordService(service, null);
    return out;
  } catch (err) {
    await recordService(service, err instanceof Error ? err.message : 'failed');
    throw err;
  }
}
