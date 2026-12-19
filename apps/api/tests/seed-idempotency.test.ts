import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UsernameSchema, HttpUrlSchema } from '@kalvi/contracts';
import { seedDatabase } from '../scripts/seed.js';
import { AiConversationModel } from '../src/modules/ai/routes.js';
import { AuditLogModel } from '../src/modules/audit/schema.js';
import { QuizModel } from '../src/modules/certificates/schema.js';
import { FeedbackModel } from '../src/modules/engagement/schema.js';
import { RegistrationModel, WaitlistModel } from '../src/modules/registrations/schema.js';
import {
  AssignmentModel,
  AssignmentSubmissionModel,
  ResourceModel,
} from '../src/modules/resources/schema.js';
import { UserModel } from '../src/modules/users/schema.js';
import {
  OrganizerSettingsModel,
  SessionModel,
  WorkshopModel,
} from '../src/modules/workshops/schema.js';

let mongod: MongoMemoryServer;

async function snapshotCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const name of Object.keys(mongoose.connection.collections).sort()) {
    counts[name] = await mongoose.connection.collections[name]!.countDocuments({});
  }
  return counts;
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_seed_test' });
  // Ensure unique & compound indexes exist before seeding twice
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe('seedDatabase idempotency & Slice 1-2 dataset', () => {
  it('runs twice with zero duplicate documents and satisfies contract rules', async () => {
    await seedDatabase({ password: 'SeedTestPassword!1' });
    const firstCounts = await snapshotCounts();

    await seedDatabase({ password: 'SeedTestPassword!1' });
    const secondCounts = await snapshotCounts();
    expect(secondCounts).toEqual(firstCounts);

    // Audit entry recorded exactly once
    const seedAudits = await AuditLogModel.countDocuments({ action: 'system.seed_completed' });
    expect(seedAudits).toBe(1);

    // Portfolio flags & mustChangePassword demo account
    const arun = await UserModel.findOne({ email: 'arunmozhi@kalvivaayil.local' });
    const kavitha = await UserModel.findOne({ email: 'kavitha@kalvivaayil.local' });
    const surya = await UserModel.findOne({ email: 'surya@kalvivaayil.local' });
    const firstLogin = await UserModel.findOne({ email: 'firstlogin@kalvivaayil.local' });
    expect(arun?.portfolioPublic).toBe(true);
    expect(kavitha?.portfolioPublic).toBe(false);
    expect(firstLogin?.mustChangePassword).toBe(true);
    expect(UsernameSchema.safeParse(firstLogin?.username).success).toBe(true);

    // Waitlist workshop is full with valid https:// meeting link and surya waitlisted
    const waitlistWs = await WorkshopModel.findOne({ title: 'TypeScript Deep Dive (Full Cohort)' });
    expect(waitlistWs?.capacity).toBe(2);
    expect(waitlistWs?.confirmedCount).toBe(2);
    const wlSession = await SessionModel.findOne({ workshopId: waitlistWs?._id });
    expect(HttpUrlSchema.safeParse(wlSession?.meetingLink).success).toBe(true);
    const wlEntry = await WaitlistModel.findOne({
      workshopId: waitlistWs?._id,
      userId: surya?._id,
    });
    expect(wlEntry?.position).toBe(1);

    // Quiz includes explanation text
    const quiz = await QuizModel.findOne({});
    expect(quiz?.questions.every((q) => Boolean(q.explanation && q.explanation.length > 0))).toBe(
      true,
    );

    // Link resources all use valid https:// URLs
    const resources = await ResourceModel.find({ deletedAt: null });
    expect(resources.length).toBeGreaterThanOrEqual(3);
    for (const r of resources) {
      expect(r.type).toBe('link');
      expect(HttpUrlSchema.safeParse(r.externalUrl).success).toBe(true);
    }

    // Assignments cover graded, ungraded, and unsubmitted states
    const assignments = await AssignmentModel.find({ deletedAt: null });
    expect(assignments.length).toBe(2);
    const graded = await AssignmentSubmissionModel.findOne({
      userId: arun?._id,
      score: { $ne: null },
    });
    const ungraded = await AssignmentSubmissionModel.findOne({
      userId: kavitha?._id,
      score: null,
    });
    expect(graded?.score).toBe(46);
    expect(ungraded).toBeTruthy();

    // Feedback aggregate matches FeedbackModel
    const hybridWs = await WorkshopModel.findOne({
      title: 'நவீன வலைப் பாதுகாப்பு மற்றும் API வடிவமைப்பு',
    });
    const fbCount = await FeedbackModel.countDocuments({ workshopId: hybridWs?._id });
    expect(fbCount).toBe(1);
    expect(hybridWs?.averageRating).toBe(5);
    expect(hybridWs?.totalRatings).toBe(1);
    const orgSettings = await OrganizerSettingsModel.findOne({});
    expect(orgSettings?.rating).toBe(5);
    expect(orgSettings?.totalRatings).toBe(1);

    // Confirmed registration without feedback exists for kavitha on hybridWs
    const kavithaHybridReg = await RegistrationModel.findOne({
      workshopId: hybridWs?._id,
      userId: kavitha?._id,
      status: 'confirmed',
    });
    const kavithaHybridFb = await FeedbackModel.findOne({
      workshopId: hybridWs?._id,
      userId: kavitha?._id,
    });
    expect(kavithaHybridReg).toBeTruthy();
    expect(kavithaHybridFb).toBeNull();

    // 2 saved AI Tutor conversations (EN + TA) for arun
    const convs = await AiConversationModel.find({ userId: arun?._id, kind: 'tutor' });
    expect(convs).toHaveLength(2);
  });
});
