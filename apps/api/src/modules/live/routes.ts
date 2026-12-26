import { Router } from 'express';
import { LiveHeartbeatSchema, LiveRecalculateSchema } from '@kalvi/contracts';
import { createRateLimiter } from '../../common/rateLimit.js';
import { validateBody } from '../../common/validate.js';
import type { AppConfig } from '../../config/env.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import type { KeyValuePort } from '../../ports/keyValue.js';
import { AttendanceModel } from '../attendance/schema.js';
import { createRequireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { isWorkshopManager, requireWorkshopAccess } from '../registrations/access.js';
import { RegistrationModel } from '../registrations/schema.js';
import { UserModel } from '../users/schema.js';
import { WorkshopModel } from '../workshops/schema.js';
import type { LiveKitPort } from './adapter.js';
import { LiveIntervalModel, LiveWebhookEventModel } from './schema.js';
import {
  buildRoomName,
  finalizeRoomAttendance,
  getAuthoritativeSeconds,
  getScheduledMinutes,
  getThresholdSeconds,
  parseRoomName,
  recomputeLiveAttendance,
  resolveWorkshopSession,
} from './service.js';

function isMongoDuplicateKey(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'code' in err && err.code === 11000);
}

export function createLiveRouter(
  authService: AuthService,
  keyValue: KeyValuePort,
  liveKit: LiveKitPort,
  config: AppConfig,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const tokenLimiter = createRateLimiter(keyValue, {
    keyPrefix: 'live-token',
    maxRequests: 20,
    windowSeconds: 60,
  });

  // Live status & config for a workshop
  router.get(
    '/workshops/:id/live/status',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.id), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null });
        if (!workshop) {
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        }
        const session = await resolveWorkshopSession(
          workshop,
          typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined,
        );
        const roomName = buildRoomName(workshopId, session._id.toString());
        const isHost = isWorkshopManager(req.actor, workshop);
        const isLearner = isHost
          ? false
          : Boolean(
              await RegistrationModel.exists({
                workshopId,
                userId: req.actor!.userId,
                status: 'confirmed',
              }),
            );
        const canJoin = isHost || isLearner;
        const summary = liveKit.isConfigured()
          ? await liveKit.getRoomSummary(roomName)
          : { active: false, participantCount: 0 };

        res.json({
          configured: liveKit.isConfigured(),
          liveMode: workshop.liveMode ?? 'external_link',
          sessionId: session._id.toString(),
          sessionTitle: session.title,
          roomName,
          roomActive: summary.active,
          canJoin,
          isHost,
          participantCount: summary.participantCount,
          fallbackUrl: canJoin ? session.meetingLink || '' : '',
          attendanceThresholdPct: workshop.attendanceThresholdPct ?? 70,
          scheduledMinutes: getScheduledMinutes(workshop, session),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Mint scoped LiveKit access token (identity derived strictly from req.actor.userId)
  router.post(
    '/workshops/:id/live/token',
    requireAuth,
    tokenLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!liveKit.isConfigured()) {
          throw new AppError({
            status: 503,
            code: 'LIVEKIT_NOT_CONFIGURED',
            title: 'Live classes are not configured on this server',
          });
        }
        const workshopId = assertValidObjectId(String(req.params.id), 'workshopId');
        const { workshop, isManager } = await requireWorkshopAccess(workshopId, req.actor!);
        const requestedSessionId =
          typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
        const session = await resolveWorkshopSession(workshop, requestedSessionId);
        const roomName = buildRoomName(workshopId, session._id.toString());
        const user = await UserModel.findById(req.actor!.userId).select('name').lean();

        const token = await liveKit.mintToken({
          roomName,
          identity: req.actor!.userId,
          name: user?.name || 'Participant',
          isHost: isManager,
        });

        res.json({
          token,
          serverUrl: liveKit.getServerUrl(),
          roomName,
          sessionId: session._id.toString(),
          participantIdentity: req.actor!.userId,
          role: isManager ? 'host' : 'participant',
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Secondary safety net for local dev without public webhook tunneling.
  // In production, opening/extending intervals requires RoomServiceClient confirmation.
  router.post(
    '/workshops/:id/live/heartbeat',
    requireAuth,
    validateBody(LiveHeartbeatSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.id), 'workshopId');
        const { workshop } = await requireWorkshopAccess(workshopId, req.actor!);
        const session = await resolveWorkshopSession(workshop, req.body.sessionId);
        const sessionId = session._id.toString();
        const userId = req.actor!.userId;
        const roomName = buildRoomName(workshopId, sessionId);
        const now = new Date();
        const action = req.body.action as 'join' | 'heartbeat' | 'leave';

        if (action === 'leave') {
          await LiveIntervalModel.updateMany(
            { workshopId, sessionId, userId, leftAt: null, source: 'heartbeat' },
            { $set: { leftAt: now, lastSeenAt: now } },
          );
          const result = await recomputeLiveAttendance({
            workshopId,
            sessionId,
            userId,
            nowMs: now.getTime(),
          });
          res.json({ ok: true, ...result });
          return;
        }

        // Anti-spoofing: in production, require LiveKit room presence before accepting join/heartbeat.
        if (config.NODE_ENV === 'production') {
          if (!liveKit.isConfigured()) {
            res.status(403).json({ code: 'LIVEKIT_NOT_CONFIGURED', title: 'LiveKit unavailable' });
            return;
          }
          const participants = await liveKit.listParticipants(roomName);
          const inRoom = participants.some((p) => p.identity === userId);
          if (!inRoom) {
            throw new AppError({
              status: 403,
              code: 'NOT_IN_ROOM',
              title: 'Participant is not currently connected to the live room',
            });
          }
        }

        const open = await LiveIntervalModel.findOne({
          workshopId,
          sessionId,
          userId,
          leftAt: null,
          source: 'heartbeat',
        });
        if (open) {
          open.lastSeenAt = now;
          await open.save();
        } else {
          await LiveIntervalModel.create({
            orgId: workshop.orgId,
            workshopId: workshop._id,
            sessionId: session._id,
            userId,
            roomName,
            joinedAt: now,
            leftAt: null,
            lastSeenAt: now,
            source: 'heartbeat',
          });
        }

        const result = await recomputeLiveAttendance({
          workshopId,
          sessionId,
          userId,
          nowMs: now.getTime(),
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        next(err);
      }
    },
  );

  // Host ends class for all participants and finalizes attendance
  router.post(
    '/workshops/:id/live/end',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.id), 'workshopId');
        const { workshop, isManager } = await requireWorkshopAccess(workshopId, req.actor!);
        if (!isManager) {
          throw new AppError({
            status: 403,
            code: 'FORBIDDEN',
            title: 'Only the host can end class',
          });
        }
        const requestedSessionId =
          typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
        const session = await resolveWorkshopSession(workshop, requestedSessionId);
        const roomName = buildRoomName(workshopId, session._id.toString());

        if (liveKit.isConfigured()) {
          await liveKit.deleteRoom(roomName);
        }
        await finalizeRoomAttendance(workshopId, session._id.toString(), roomName);
        res.json({ ended: true, roomName, sessionId: session._id.toString() });
      } catch (err) {
        next(err);
      }
    },
  );

  // Organizer/admin sees full roster; confirmed learner sees only their own live attendance status.
  router.get(
    '/workshops/:id/live/attendance',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.id), 'workshopId');
        const { workshop, isManager } = await requireWorkshopAccess(workshopId, req.actor!);
        const requestedSessionId =
          typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
        const session = await resolveWorkshopSession(workshop, requestedSessionId);
        const sessionId = session._id.toString();
        const thresholdSeconds = getThresholdSeconds(workshop, session);
        const scheduledMinutes = getScheduledMinutes(workshop, session);
        const nowMs = Date.now();

        if (!isManager) {
          const userId = req.actor!.userId;
          const [stats, record, me] = await Promise.all([
            getAuthoritativeSeconds(workshopId, sessionId, userId, nowMs),
            AttendanceModel.findOne({ sessionId: session._id, userId }).lean(),
            UserModel.findById(userId).select('name').lean(),
          ]);
          const progressPct = Math.min(
            100,
            Math.round((stats.seconds / Math.max(1, thresholdSeconds)) * 100),
          );
          res.json({
            workshopId,
            sessionId,
            thresholdPct: workshop.attendanceThresholdPct ?? 70,
            scheduledMinutes,
            items: [
              {
                userId,
                name: me?.name || '',
                attendedSeconds: stats.seconds,
                attendedMinutes: Math.round((stats.seconds / 60) * 10) / 10,
                thresholdSeconds,
                progressPct,
                status: record?.status ?? 'none',
                source: record?.method ?? 'none',
                inProgress: stats.inProgress,
              },
            ],
          });
          return;
        }

        const [regs, records] = await Promise.all([
          RegistrationModel.find({ workshopId, status: 'confirmed' })
            .populate('userId', 'name')
            .lean(),
          AttendanceModel.find({ sessionId: session._id }).lean(),
        ]);
        const recordByUser = new Map(records.map((r) => [r.userId.toString(), r]));
        const items = [];
        for (const reg of regs) {
          const populated = reg.userId as unknown as {
            _id: { toString: () => string };
            name?: string;
          } | null;
          if (!populated?._id) continue;
          const uid = populated._id.toString();
          const stats = await getAuthoritativeSeconds(workshopId, sessionId, uid, nowMs);
          const record = recordByUser.get(uid);
          items.push({
            userId: uid,
            name: populated.name || '',
            attendedSeconds: stats.seconds,
            attendedMinutes: Math.round((stats.seconds / 60) * 10) / 10,
            thresholdSeconds,
            progressPct: Math.min(
              100,
              Math.round((stats.seconds / Math.max(1, thresholdSeconds)) * 100),
            ),
            status: record?.status ?? 'none',
            source: record?.method ?? 'none',
            inProgress: stats.inProgress,
          });
        }

        res.json({
          workshopId,
          sessionId,
          thresholdPct: workshop.attendanceThresholdPct ?? 70,
          scheduledMinutes,
          items,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Explicit organizer recalculate endpoint (can optionally overwrite manual marks)
  router.post(
    '/workshops/:id/live/attendance/recalculate',
    requireAuth,
    validateBody(LiveRecalculateSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.id), 'workshopId');
        const { workshop, isManager } = await requireWorkshopAccess(workshopId, req.actor!);
        if (!isManager) {
          throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Forbidden' });
        }
        const session = await resolveWorkshopSession(workshop, req.body.sessionId);
        const sessionId = session._id.toString();
        const userIds = await LiveIntervalModel.distinct('userId', { workshopId, sessionId });
        let updated = 0;
        for (const uid of userIds) {
          const out = await recomputeLiveAttendance({
            workshopId,
            sessionId,
            userId: uid.toString(),
            overwriteManual: Boolean(req.body.overwriteManual),
          });
          if (out.marked) updated += 1;
        }
        res.json({ sessionId, updated });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

/**
 * Mounted BEFORE express.json(), sanitizeBody, and per-IP rate limiters in app.ts.
 */
export function createLiveKitWebhookHandler(liveKit: LiveKitPort, logger: Logger) {
  return async (
    req: { body: Buffer | string; headers: Record<string, string | string[] | undefined> },
    res: { status: (code: number) => { json: (body: unknown) => void } },
  ) => {
    if (!liveKit.isConfigured()) {
      res.status(503).json({ code: 'LIVEKIT_NOT_CONFIGURED', title: 'LiveKit not configured' });
      return;
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body ?? '');
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization : '';

    let event;
    try {
      event = await liveKit.verifyWebhook(rawBody, authHeader);
    } catch {
      res.status(401).json({ code: 'INVALID_WEBHOOK_SIGNATURE', title: 'Invalid signature' });
      return;
    }

    const eventId = event.id;
    if (!eventId) {
      res.status(400).json({ code: 'MISSING_EVENT_ID', title: 'Missing webhook event id' });
      return;
    }

    try {
      await LiveWebhookEventModel.create({
        eventId,
        eventType: event.event,
        receivedAt: new Date(),
      });
    } catch (err) {
      if (isMongoDuplicateKey(err)) {
        res.status(200).json({ ok: true, duplicate: true });
        return;
      }
      logger.error({ err, eventId }, 'Failed to record LiveKit webhook event id');
      res.status(500).json({ code: 'WEBHOOK_ERROR', title: 'Webhook persistence error' });
      return;
    }

    try {
      const roomName = event.room?.name ?? '';
      const parsed = parseRoomName(roomName);
      if (!parsed) {
        res.status(200).json({ ok: true, ignored: true });
        return;
      }
      const { workshopId, sessionId } = parsed;
      const eventMs = event.createdAt ? Number(event.createdAt) * 1000 : Date.now();
      const eventDate = Number.isFinite(eventMs) && eventMs > 0 ? new Date(eventMs) : new Date();

      if (event.event === 'participant_joined' && event.participant?.identity) {
        const userId = event.participant.identity;
        const workshop = await WorkshopModel.findById(workshopId).select('orgId').lean();
        if (workshop) {
          await LiveIntervalModel.create({
            orgId: workshop.orgId,
            workshopId,
            sessionId,
            userId,
            roomName,
            joinedAt: eventDate,
            leftAt: null,
            lastSeenAt: eventDate,
            source: 'webhook',
          });
        }
      } else if (event.event === 'participant_left' && event.participant?.identity) {
        const userId = event.participant.identity;
        const open = await LiveIntervalModel.findOne({
          workshopId,
          sessionId,
          userId,
          roomName,
          leftAt: null,
          source: 'webhook',
        }).sort({ joinedAt: -1 });
        if (open) {
          open.leftAt = eventDate >= open.joinedAt ? eventDate : open.joinedAt;
          open.lastSeenAt = open.leftAt;
          await open.save();
        }
        await recomputeLiveAttendance({
          workshopId,
          sessionId,
          userId,
          nowMs: eventDate.getTime(),
        });
      } else if (event.event === 'room_finished') {
        await finalizeRoomAttendance(workshopId, sessionId, roomName, eventDate);
      }

      res.status(200).json({ ok: true });
    } catch (err) {
      // Roll back the claimed eventId so LiveKit retries are not silently dropped.
      await LiveWebhookEventModel.deleteOne({ eventId }).catch(() => undefined);
      logger.error({ err, eventId }, 'LiveKit webhook handler failed');
      res.status(500).json({ code: 'WEBHOOK_HANDLER_FAILED', title: 'Webhook processing failed' });
    }
  };
}
