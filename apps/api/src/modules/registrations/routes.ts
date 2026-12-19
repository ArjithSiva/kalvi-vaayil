import { Router } from 'express';
import { RegisterWorkshopSchema } from '@kalvi/contracts';
import { validateBody } from '../../common/validate.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { enqueueOutboxEvent } from '../../platform/outbox.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { WorkshopModel } from '../workshops/schema.js';
import { RegistrationModel, WaitlistModel } from './schema.js';
import { compactWaitlist } from './waitlist.js';

export function createRegistrationsRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.post(
    '/workshops/:workshopId',
    requireAuth,
    validateBody(RegisterWorkshopSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const userId = req.actor!.userId;
        const mode = req.body.mode;

        const target = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null }).select(
          'mode status',
        );
        if (!target) {
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        }
        // An online-only workshop cannot be attended physically and vice versa.
        if (
          (target.mode === 'online' && mode !== 'online') ||
          (target.mode === 'physical' && mode === 'online')
        ) {
          throw new AppError({
            status: 400,
            code: 'INVALID_MODE',
            title: 'Attendance mode not available',
            message: `This workshop is ${target.mode}; choose a matching attendance mode.`,
          });
        }

        const existing = await RegistrationModel.findOne({ userId, workshopId });
        if (existing?.status === 'confirmed') {
          throw new AppError({
            status: 409,
            code: 'ALREADY_REGISTERED',
            title: 'Already registered',
          });
        }

        // Atomic seat reservation: only increments confirmedCount when below capacity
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

        if (!reserved) {
          const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null });
          if (!workshop) {
            throw new AppError({
              status: 404,
              code: 'WORKSHOP_NOT_FOUND',
              title: 'Workshop not found',
            });
          }
          if (workshop.status !== 'published') {
            throw new AppError({
              status: 400,
              code: 'NOT_OPEN',
              title: 'Workshop is not open for registration',
            });
          }
          const alreadyWaitlisted = await WaitlistModel.findOne({ userId, workshopId });
          if (alreadyWaitlisted) {
            res.status(200).json({ status: 'waitlisted', position: alreadyWaitlisted.position });
            return;
          }
          const last = await WaitlistModel.findOne({ workshopId })
            .sort({ position: -1 })
            .select('position');
          const entry = await WaitlistModel.create({
            orgId: workshop.orgId,
            userId,
            workshopId,
            preferredMode: mode,
            position: (last?.position ?? 0) + 1,
          });
          res.status(202).json({ status: 'waitlisted', position: entry.position });
          return;
        }

        let registration;
        try {
          registration = await RegistrationModel.findOneAndUpdate(
            { userId, workshopId },
            {
              $set: {
                orgId: reserved.orgId,
                status: 'confirmed',
                mode,
                registeredAt: new Date(),
              },
            },
            { upsert: true, returnDocument: 'after' },
          );
        } catch (regErr) {
          // Roll back seat counter so confirmedCount never drifts above actual rows
          await WorkshopModel.findOneAndUpdate(
            { _id: workshopId, confirmedCount: { $gt: 0 } },
            { $inc: { confirmedCount: -1 } },
          );
          throw regErr;
        }

        await enqueueOutboxEvent('registration.confirmed', {
          workshopId,
          userId,
          mode,
        });

        res.status(201).json({ status: 'confirmed', registration });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/workshops/:workshopId',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const userId = req.actor!.userId;

        const cancelled = await RegistrationModel.findOneAndUpdate(
          { userId, workshopId, status: 'confirmed' },
          { $set: { status: 'cancelled' } },
          { returnDocument: 'after' },
        );
        if (!cancelled) {
          // Not registered: the learner may be leaving the waitlist instead.
          const left = await WaitlistModel.findOneAndDelete({ userId, workshopId });
          if (left) {
            await compactWaitlist(workshopId, left.position);
            res.status(200).json({ status: 'left_waitlist', promotedUserId: null });
            return;
          }
          throw new AppError({
            status: 404,
            code: 'REGISTRATION_NOT_FOUND',
            title: 'Registration not found',
          });
        }

        // Check waitlist to promote next person while preserving preferredMode
        const nextWait = await WaitlistModel.findOneAndDelete(
          { workshopId },
          { sort: { position: 1 } },
        );
        if (nextWait) {
          await compactWaitlist(workshopId, nextWait.position);
          await RegistrationModel.findOneAndUpdate(
            { userId: nextWait.userId, workshopId },
            {
              $set: {
                orgId: nextWait.orgId,
                status: 'confirmed',
                mode: nextWait.preferredMode,
                registeredAt: new Date(),
              },
            },
            { upsert: true, returnDocument: 'after' },
          );
          await enqueueOutboxEvent('waitlist.promoted', {
            workshopId,
            userId: nextWait.userId.toString(),
            mode: nextWait.preferredMode,
          });
          res.status(200).json({ status: 'cancelled', promotedUserId: nextWait.userId.toString() });
          return;
        }

        await WorkshopModel.findOneAndUpdate(
          { _id: workshopId, confirmedCount: { $gt: 0 } },
          { $inc: { confirmedCount: -1 } },
        );
        res.status(200).json({ status: 'cancelled', promotedUserId: null });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const registrations = await RegistrationModel.find({
        userId: req.actor!.userId,
        status: 'confirmed',
      })
        .populate('workshopId', 'title mode venue status startDate endDate')
        .sort({ registeredAt: -1 })
        .lean();
      const waitlist = await WaitlistModel.find({ userId: req.actor!.userId })
        .populate('workshopId', 'title mode startDate')
        .sort({ position: 1 })
        .lean();
      res.json({ registrations, waitlist });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/workshops/:workshopId',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null }).select(
          'organizerId',
        );
        if (!workshop) {
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        }
        if (req.actor!.role !== 'admin' && workshop.organizerId.toString() !== req.actor!.userId) {
          throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Not your workshop' });
        }
        const items = await RegistrationModel.find({ workshopId, status: 'confirmed' })
          .populate('userId', 'name email username')
          .sort({ registeredAt: 1 })
          .lean();
        res.json({ items, total: items.length });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
