import { enqueueOutboxEvent } from '../../platform/outbox.js';
import { WorkshopModel } from '../workshops/schema.js';
import { RegistrationModel, WaitlistModel } from './schema.js';

/** Closes the gap left by a removed waitlist entry so positions stay 1..n. */
export async function compactWaitlist(workshopId: string, removedPosition: number): Promise<void> {
  await WaitlistModel.updateMany(
    { workshopId, position: { $gt: removedPosition } },
    { $inc: { position: -1 } },
  );
}

/**
 * Fills free seats from the waitlist (oldest first). Used when an organizer raises capacity.
 * Each seat is reserved atomically before a waitlisted learner is confirmed, so capacity is never exceeded.
 */
export async function promoteWaitlistIntoFreeSeats(workshopId: string): Promise<string[]> {
  const promoted: string[] = [];
  for (;;) {
    const reserved = await WorkshopModel.findOneAndUpdate(
      {
        _id: workshopId,
        status: 'published',
        deletedAt: null,
        $expr: { $lt: ['$confirmedCount', '$capacity'] },
      },
      { $inc: { confirmedCount: 1 } },
      { returnDocument: 'after' },
    );
    if (!reserved) break;

    const next = await WaitlistModel.findOneAndDelete({ workshopId }, { sort: { position: 1 } });
    if (!next) {
      await WorkshopModel.updateOne(
        { _id: workshopId, confirmedCount: { $gt: 0 } },
        { $inc: { confirmedCount: -1 } },
      );
      break;
    }
    await compactWaitlist(workshopId, next.position);
    await RegistrationModel.findOneAndUpdate(
      { userId: next.userId, workshopId },
      {
        $set: {
          orgId: next.orgId,
          status: 'confirmed',
          mode: next.preferredMode,
          registeredAt: new Date(),
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    await enqueueOutboxEvent('waitlist.promoted', {
      workshopId,
      userId: next.userId.toString(),
      mode: next.preferredMode,
    });
    promoted.push(next.userId.toString());
  }
  return promoted;
}
