import mongoose from 'mongoose';
import { AppError } from '../../lib/errors.js';
import { AttendanceModel } from '../attendance/schema.js';
import { RegistrationModel } from '../registrations/schema.js';
import {
  SessionModel,
  WorkshopModel,
  type SessionDoc,
  type WorkshopDoc,
} from '../workshops/schema.js';
import { LiveIntervalModel } from './schema.js';

const OBJECT_ID_RE = '[0-9a-fA-F]{24}';
const ROOM_NAME_RE = new RegExp(`^kv-w-(${OBJECT_ID_RE})-s-(${OBJECT_ID_RE})$`);

export function buildRoomName(workshopId: string, sessionId: string): string {
  return `kv-w-${workshopId}-s-${sessionId}`;
}

export function parseRoomName(roomName: string): { workshopId: string; sessionId: string } | null {
  const match = ROOM_NAME_RE.exec(roomName);
  if (!match || !match[1] || !match[2]) return null;
  return { workshopId: match[1], sessionId: match[2] };
}

/**
 * Resolves the target session for a workshop's live classroom:
 * 1. Explicit `requestedSessionId` (validated against the workshop).
 * 2. Active session currently in progress.
 * 3. Nearest upcoming session.
 * 4. Most recent session.
 * 5. Creates a default online session when the workshop has none yet.
 */
export async function resolveWorkshopSession(
  workshop: WorkshopDoc,
  requestedSessionId?: string,
  now = new Date(),
): Promise<SessionDoc> {
  if (requestedSessionId && mongoose.isValidObjectId(requestedSessionId)) {
    const explicit = await SessionModel.findOne({
      _id: requestedSessionId,
      workshopId: workshop._id,
      deletedAt: null,
    });
    if (!explicit) {
      throw new AppError({
        status: 404,
        code: 'SESSION_NOT_FOUND',
        title: 'Session not found for this workshop',
      });
    }
    return explicit;
  }

  const sessions = await SessionModel.find({ workshopId: workshop._id, deletedAt: null }).sort({
    startTime: 1,
  });
  if (sessions.length === 0) {
    const durationMinutes = workshop.liveScheduledMinutes ?? 60;
    return SessionModel.create({
      orgId: workshop.orgId,
      workshopId: workshop._id,
      title: `${workshop.title} — Live Class`,
      description: '',
      date: now,
      startTime: now,
      endTime: new Date(now.getTime() + durationMinutes * 60_000),
      meetingLink: '',
      attendanceMode: 'manual',
    });
  }

  const active = sessions.find((s) => s.startTime <= now && s.endTime >= now);
  if (active) return active;

  const upcoming = sessions.find((s) => s.startTime > now);
  if (upcoming) return upcoming;

  return sessions[sessions.length - 1]!;
}

export function getScheduledMinutes(workshop: WorkshopDoc, session: SessionDoc): number {
  if (workshop.liveScheduledMinutes && workshop.liveScheduledMinutes >= 5) {
    return workshop.liveScheduledMinutes;
  }
  const diffMinutes = Math.round(
    (session.endTime.getTime() - session.startTime.getTime()) / 60_000,
  );
  if (diffMinutes >= 5 && diffMinutes <= 720) return diffMinutes;
  return 60;
}

export function getThresholdSeconds(workshop: WorkshopDoc, session: SessionDoc): number {
  const scheduledMinutes = getScheduledMinutes(workshop, session);
  const pct = workshop.attendanceThresholdPct ?? 70;
  return Math.max(1, Math.round((scheduledMinutes * 60 * pct) / 100));
}

/** Merges overlapping intervals across reconnects and returns total active seconds. */
export function mergeIntervalsAndSumSeconds(
  intervals: Array<{ joinedAt: Date; leftAt: Date | null; lastSeenAt?: Date }>,
  nowMs = Date.now(),
): number {
  if (intervals.length === 0) return 0;
  const ranges = intervals
    .map((iv) => {
      const start = iv.joinedAt.getTime();
      const end = iv.leftAt ? iv.leftAt.getTime() : Math.max(start, nowMs);
      return [start, Math.max(start, end)] as const;
    })
    .sort((a, b) => a[0] - b[0]);

  let totalMs = 0;
  let [curStart, curEnd] = ranges[0]!;
  for (let i = 1; i < ranges.length; i += 1) {
    const [nextStart, nextEnd] = ranges[i]!;
    if (nextStart <= curEnd) {
      curEnd = Math.max(curEnd, nextEnd);
    } else {
      totalMs += curEnd - curStart;
      curStart = nextStart;
      curEnd = nextEnd;
    }
  }
  totalMs += curEnd - curStart;
  return Math.floor(totalMs / 1000);
}

/**
 * Selects authoritative intervals for a participant in a session:
 * if any webhook intervals exist for (sessionId, userId), heartbeat intervals are ignored.
 */
export async function getAuthoritativeSeconds(
  workshopId: string,
  sessionId: string,
  userId: string,
  nowMs = Date.now(),
): Promise<{ seconds: number; inProgress: boolean; usedSource: 'webhook' | 'heartbeat' | 'none' }> {
  const all = await LiveIntervalModel.find({ workshopId, sessionId, userId })
    .sort({ joinedAt: 1 })
    .lean();
  if (all.length === 0) return { seconds: 0, inProgress: false, usedSource: 'none' };

  const webhookIntervals = all.filter((i) => i.source === 'webhook');
  const selected = webhookIntervals.length > 0 ? webhookIntervals : all;
  const inProgress = selected.some((i) => i.leftAt === null);
  return {
    seconds: mergeIntervalsAndSumSeconds(selected, nowMs),
    inProgress,
    usedSource: webhookIntervals.length > 0 ? 'webhook' : 'heartbeat',
  };
}

export interface RecomputeResult {
  seconds: number;
  thresholdSeconds: number;
  marked: boolean;
  skippedManual: boolean;
  skippedNonLearner: boolean;
}

/**
 * Recomputes automatic attendance for one learner in one session.
 * - Never creates learner attendance for hosts/organizers/admins unless they have a confirmed learner registration.
 * - Never overwrites a manually set attendance record unless `overwriteManual` is explicitly true.
 */
export async function recomputeLiveAttendance(params: {
  workshopId: string;
  sessionId: string;
  userId: string;
  overwriteManual?: boolean;
  nowMs?: number;
}): Promise<RecomputeResult> {
  const { workshopId, sessionId, userId, overwriteManual = false, nowMs = Date.now() } = params;
  const [workshop, session, isLearner] = await Promise.all([
    WorkshopModel.findOne({ _id: workshopId, deletedAt: null }),
    SessionModel.findOne({ _id: sessionId, workshopId, deletedAt: null }),
    RegistrationModel.exists({ workshopId, userId, status: 'confirmed' }),
  ]);
  if (!workshop || !session || !isLearner) {
    return {
      seconds: 0,
      thresholdSeconds: 0,
      marked: false,
      skippedManual: false,
      skippedNonLearner: !isLearner,
    };
  }

  const thresholdSeconds = getThresholdSeconds(workshop, session);
  const { seconds } = await getAuthoritativeSeconds(workshopId, sessionId, userId, nowMs);

  const existing = await AttendanceModel.findOne({ sessionId: session._id, userId });
  if (existing && existing.method === 'manual' && !overwriteManual) {
    return {
      seconds,
      thresholdSeconds,
      marked: false,
      skippedManual: true,
      skippedNonLearner: false,
    };
  }

  if (seconds >= thresholdSeconds) {
    await AttendanceModel.findOneAndUpdate(
      { sessionId: session._id, userId },
      {
        $set: {
          orgId: workshop.orgId,
          workshopId: workshop._id,
          status: 'present',
          method: 'livekit_auto',
          durationSeconds: seconds,
          markedAt: new Date(nowMs),
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    return {
      seconds,
      thresholdSeconds,
      marked: true,
      skippedManual: false,
      skippedNonLearner: false,
    };
  }

  if (existing && existing.method === 'livekit_auto') {
    await AttendanceModel.updateOne({ _id: existing._id }, { $set: { durationSeconds: seconds } });
  }

  return {
    seconds,
    thresholdSeconds,
    marked: false,
    skippedManual: false,
    skippedNonLearner: false,
  };
}

/** Closes any still-open intervals for a room and finalizes attendance for all participants. */
export async function finalizeRoomAttendance(
  workshopId: string,
  sessionId: string,
  roomName: string,
  now = new Date(),
): Promise<void> {
  await LiveIntervalModel.updateMany(
    { workshopId, sessionId, roomName, leftAt: null },
    { $set: { leftAt: now, lastSeenAt: now } },
  );

  const userIds = await LiveIntervalModel.distinct('userId', { workshopId, sessionId });
  for (const uid of userIds) {
    await recomputeLiveAttendance({
      workshopId,
      sessionId,
      userId: uid.toString(),
      nowMs: now.getTime(),
    });
  }
}
