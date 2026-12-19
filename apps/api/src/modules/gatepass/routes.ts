import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../../common/validate.js';
import { getSigningSecret, type AppConfig } from '../../config/env.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { AttendanceModel } from '../attendance/schema.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { RegistrationModel } from '../registrations/schema.js';
import { SessionModel, WorkshopModel } from '../workshops/schema.js';
import { GatePassModel, signGatePassCode, verifyGatePassToken } from './schema.js';

const ScanGatePassSchema = z.object({
  token: z.string().min(10),
});

const SCAN_WINDOW_MS = 60 * 60 * 1000;

/** The session running now (with a 1 h grace either side), otherwise the one starting closest to now. */
export function pickSessionForScan<T extends { startTime: Date; endTime: Date }>(
  sessions: T[],
  now: Date,
): T | null {
  if (sessions.length === 0) return null;
  const t = now.getTime();
  const live = sessions.find(
    (s) => s.startTime.getTime() - SCAN_WINDOW_MS <= t && t <= s.endTime.getTime() + SCAN_WINDOW_MS,
  );
  if (live) return live;
  return [...sessions].sort(
    (a, b) => Math.abs(a.startTime.getTime() - t) - Math.abs(b.startTime.getTime() - t),
  )[0]!;
}

export function createGatePassRouter(authService: AuthService, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.get(
    '/workshops/:workshopId',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const [workshop, reg] = await Promise.all([
          WorkshopModel.findOne({ _id: workshopId, deletedAt: null }),
          RegistrationModel.findOne({ userId: req.actor!.userId, workshopId, status: 'confirmed' }),
        ]);
        if (!workshop)
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        if (!reg)
          throw new AppError({ status: 403, code: 'NOT_REGISTERED', title: 'Not registered' });
        if (workshop.mode === 'online') {
          throw new AppError({
            status: 400,
            code: 'ONLINE_ONLY',
            title: 'Gate pass is only for physical or hybrid workshops',
          });
        }

        let pass = await GatePassModel.findOne({ registrationId: reg._id });
        if (!pass) {
          pass = await GatePassModel.create({
            orgId: workshop.orgId,
            registrationId: reg._id,
            workshopId: workshop._id,
            userId: req.actor!.userId,
            code: crypto.randomBytes(12).toString('base64url'),
          });
        }

        res.json({
          gatePassId: pass._id.toString(),
          token: signGatePassCode(pass.code, getSigningSecret(config)),
          workshopTitle: workshop.title,
          venue: workshop.venue,
          isValid: pass.isValid,
          scannedAt: pass.scannedAt,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/scan',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(ScanGatePassSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const code = verifyGatePassToken(req.body.token, getSigningSecret(config));
        if (!code) {
          throw new AppError({
            status: 400,
            code: 'INVALID_PASS',
            title: 'Invalid gate pass token',
          });
        }

        const pass = await GatePassModel.findOne({ code }).populate('userId', 'name email');
        if (!pass)
          throw new AppError({ status: 404, code: 'PASS_NOT_FOUND', title: 'Gate pass not found' });

        const workshop = await WorkshopModel.findById(pass.workshopId).select('organizerId title');
        if (!workshop)
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        if (req.actor!.role !== 'admin' && workshop.organizerId.toString() !== req.actor!.userId) {
          throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Not your workshop' });
        }
        if (!pass.isValid) {
          throw new AppError({
            status: 409,
            code: 'PASS_REVOKED',
            title: 'Gate pass is no longer valid',
          });
        }

        // A pass is reusable across a multi-session workshop: each scan checks the learner into the
        // session that is running now (or the closest one), and a session can only be scanned once.
        const now = new Date();
        const sessions = await SessionModel.find({ workshopId: pass.workshopId, deletedAt: null });
        const session = pickSessionForScan(sessions, now);
        if (!session) {
          throw new AppError({
            status: 400,
            code: 'NO_SESSIONS',
            title: 'This workshop has no sessions yet',
          });
        }
        const already = await AttendanceModel.exists({
          sessionId: session._id,
          userId: pass.userId,
          status: 'present',
        });
        if (already) {
          throw new AppError({
            status: 409,
            code: 'PASS_ALREADY_USED',
            title: 'Gate pass already used for this session',
          });
        }

        pass.scannedAt = now;
        await pass.save();
        await AttendanceModel.findOneAndUpdate(
          { sessionId: session._id, userId: pass.userId },
          {
            $set: {
              orgId: pass.orgId,
              workshopId: pass.workshopId,
              status: 'present',
              method: 'qr',
              markedAt: now,
            },
          },
          { upsert: true, returnDocument: 'after' },
        );

        res.json({
          success: true,
          workshopTitle: workshop.title,
          participant: pass.userId,
          sessionId: session._id.toString(),
          sessionTitle: session.title,
          scannedAt: now,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
