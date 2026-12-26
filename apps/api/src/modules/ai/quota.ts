import { AppError } from '../../lib/errors.js';
import type { KeyValuePort } from '../../ports/keyValue.js';
import { AppSettingsModel } from '../admin/schema.js';
import { UserModel } from '../users/schema.js';

/** Seeded demo accounts use this domain and get the smaller allowance. */
const DEMO_EMAIL = /@kalvivaayil\.local$/i;

async function limitFor(userId: string): Promise<{ limit: number; demo: boolean }> {
  const [user, settings] = await Promise.all([
    UserModel.findById(userId).select('email').lean(),
    AppSettingsModel.findById('global').lean(),
  ]);
  const demo = DEMO_EMAIL.test(user?.email ?? '');
  const limit = demo ? (settings?.aiDailyDemoLimit ?? 20) : (settings?.aiDailyRealLimit ?? 200);
  return { limit, demo };
}

/** Days roll over at midnight in India. */
export function quotaDay(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

const keyFor = (userId: string) => `ai:quota:${userId}:${quotaDay()}`;

export async function consumeDailyQuota(kv: KeyValuePort, userId: string): Promise<void> {
  const { limit } = await limitFor(userId);
  const used = await kv.incr(keyFor(userId), 86_400);
  if (used > limit) {
    throw new AppError({
      status: 429,
      code: 'AI_DAILY_QUOTA',
      title: 'Daily AI limit reached',
      message: `You have reached your daily limit of ${limit} AI messages.`,
    });
  }
}

export async function getQuotaStatus(kv: KeyValuePort, userId: string) {
  const { limit, demo } = await limitFor(userId);
  const used = Number((await kv.get(keyFor(userId))) ?? 0);
  return { limit, used: Math.min(used, limit), demo };
}
