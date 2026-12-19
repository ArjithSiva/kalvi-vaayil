import { Router } from 'express';
import { MarkAttendanceSchema, ScanRotatingQrSchema } from '@kalvi/contracts';
import { validateBody } from '../../common/validate.js';
import { getSigningSecret, type AppConfig } from '../../config/env.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { RegistrationModel } from '../registrations/schema.js';
import { SessionModel, WorkshopModel } from '../workshops/schema.js';
import {
  AttendanceModel,
  PresenceChallengeModel,
  PresenceCheckModel,
  signRotatingQrToken,
  verifyRotatingQrToken,
} from './schema.js';

async function assertWorkshopOwnerOrAdmin(
  workshopId: string,
  actor: NonNullable<AuthenticatedRequest['actor']>,
) {
  const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null }).select(
    'organizerId',
  );
  if (!workshop) {
    throw new AppError({ status: 404, code: 'WORKSHOP_NOT_FOUND', title: 'Workshop not found' });
  }
  if (actor.role !== 'admin' && workshop.organizerId.toString() !== actor.userId) {
    throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Not your workshop' });
  }
}

export function createAttendanceRouter(authService: AuthService, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.post(
    '/sessions/:sessionId/manual',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(MarkAttendanceSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const sessionId = assertValidObjectId(String(req.params.sessionId), 'sessionId');
        const session = await SessionModel.findById(sessionId);
        if (!session)
          throw new AppError({
            status: 404,
            code: 'SESSION_NOT_FOUND',
            title: 'Session not found',
          });
        await assertWorkshopOwnerOrAdmin(session.workshopId.toString(), req.actor!);

        const results = [];
        for (const mark of req.body.marks) {
          const userId = assertValidObjectId(mark.userId, 'userId');
          const doc = await AttendanceModel.findOneAndUpdate(
            { sessionId: session._id, userId },
            {
              $set: {
                orgId: session.orgId,
                workshopId: session.workshopId,
                status: mark.status,
                method: 'manual',
                markedAt: new Date(),
              },
            },
            { upsert: true, returnDocument: 'after' },
          );
          results.push(doc);
        }
        res.json({ updated: results.length, records: results });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/sessions/:sessionId/qr',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const sessionId = assertValidObjectId(String(req.params.sessionId), 'sessionId');
        const session = await SessionModel.findById(sessionId);
        if (!session)
          throw new AppError({
            status: 404,
            code: 'SESSION_NOT_FOUND',
            title: 'Session not found',
          });
        await assertWorkshopOwnerOrAdmin(session.workshopId.toString(), req.actor!);
        res.json(signRotatingQrToken(sessionId, getSigningSecret(config)));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/sessions/:sessionId',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const sessionId = assertValidObjectId(String(req.params.sessionId), 'sessionId');
        const session = await SessionModel.findById(sessionId);
        if (!session)
          throw new AppError({
            status: 404,
            code: 'SESSION_NOT_FOUND',
            title: 'Session not found',
          });
        await assertWorkshopOwnerOrAdmin(session.workshopId.toString(), req.actor!);
        const records = await AttendanceModel.find({ sessionId }).populate('userId', 'name email');
        res.json({ items: records });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/workshops/:workshopId/me',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const [totalSessions, presentSessions] = await Promise.all([
          SessionModel.countDocuments({ workshopId, deletedAt: null }),
          AttendanceModel.countDocuments({
            workshopId,
            userId: req.actor!.userId,
            status: 'present',
          }),
        ]);
        const percentage =
          totalSessions > 0 ? Math.round((presentSessions / totalSessions) * 100) : 0;
        res.json({ totalSessions, presentSessions, percentage });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/qr/scan',
    requireAuth,
    validateBody(ScanRotatingQrSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const verified = verifyRotatingQrToken(req.body.token, getSigningSecret(config));
        if (!verified) {
          throw new AppError({
            status: 400,
            code: 'INVALID_QR',
            title: 'QR code invalid or expired',
          });
        }
        const session = await SessionModel.findById(verified.sessionId);
        if (!session)
          throw new AppError({
            status: 404,
            code: 'SESSION_NOT_FOUND',
            title: 'Session not found',
          });

        const reg = await RegistrationModel.findOne({
          userId: req.actor!.userId,
          workshopId: session.workshopId,
          status: 'confirmed',
        });
        if (!reg) {
          throw new AppError({
            status: 403,
            code: 'NOT_REGISTERED',
            title: 'Not registered for this workshop',
          });
        }

        const record = await AttendanceModel.findOneAndUpdate(
          { sessionId: session._id, userId: req.actor!.userId },
          {
            $set: {
              orgId: session.orgId,
              workshopId: session.workshopId,
              status: 'present',
              method: 'qr',
              markedAt: new Date(),
            },
          },
          { upsert: true, returnDocument: 'after' },
        );
        res.json({ status: 'present', record });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/sessions/:sessionId/presence/challenge',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const sessionId = assertValidObjectId(String(req.params.sessionId), 'sessionId');
        const session = await SessionModel.findById(sessionId);
        if (!session)
          throw new AppError({
            status: 404,
            code: 'SESSION_NOT_FOUND',
            title: 'Session not found',
          });
        await assertWorkshopOwnerOrAdmin(session.workshopId.toString(), req.actor!);
        const now = new Date();
        const challenge = await PresenceChallengeModel.create({
          sessionId: session._id,
          workshopId: session.workshopId,
          windowStart: now,
          windowEnd: new Date(now.getTime() + 2 * 60_000),
          trigger: 'manual',
        });
        res.status(201).json(challenge);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/presence/:challengeId/confirm',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const challengeId = assertValidObjectId(String(req.params.challengeId), 'challengeId');
        const challenge = await PresenceChallengeModel.findById(challengeId);
        if (!challenge)
          throw new AppError({
            status: 404,
            code: 'CHALLENGE_NOT_FOUND',
            title: 'Challenge not found',
          });
        const registered = await RegistrationModel.exists({
          userId: req.actor!.userId,
          workshopId: challenge.workshopId,
          status: 'confirmed',
        });
        if (!registered) {
          throw new AppError({
            status: 403,
            code: 'NOT_REGISTERED',
            title: 'Not registered for this workshop',
          });
        }
        const now = new Date();
        if (now > challenge.windowEnd) {
          throw new AppError({
            status: 400,
            code: 'CHALLENGE_EXPIRED',
            title: 'Presence window expired',
          });
        }
        await PresenceCheckModel.findOneAndUpdate(
          { challengeId: challenge._id, userId: req.actor!.userId },
          { $setOnInsert: { sessionId: challenge.sessionId, confirmedAt: now } },
          { upsert: true, returnDocument: 'after' },
        );
        res.json({ confirmed: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
