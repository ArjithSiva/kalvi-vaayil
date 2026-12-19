import mongoose from 'mongoose';
import { Router } from 'express';
import { CreateAnnouncementSchema, SubmitFeedbackSchema } from '@kalvi/contracts';
import { validateBody } from '../../common/validate.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { enqueueOutboxEvent } from '../../platform/outbox.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { RegistrationModel } from '../registrations/schema.js';
import { OrganizerSettingsModel, WorkshopModel } from '../workshops/schema.js';
import { AnnouncementModel, FeedbackModel, NotificationModel } from './schema.js';
import { requireWorkshopAccess } from '../registrations/access.js';

export function createEngagementRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  // Unified Announcements
  router.post(
    '/workshops/:workshopId/announcements',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(CreateAnnouncementSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null });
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

        const announcement = await AnnouncementModel.create({
          orgId: workshop.orgId,
          workshopId: workshop._id,
          title: req.body.title,
          content: req.body.content,
          createdBy: req.actor!.userId,
        });

        // Create in-app notifications for confirmed participants
        const regs = await RegistrationModel.find({
          workshopId: workshop._id,
          status: 'confirmed',
        }).select('userId');
        if (regs.length > 0) {
          await NotificationModel.insertMany(
            regs.map((r) => ({
              orgId: workshop.orgId,
              userId: r.userId,
              type: 'announcement',
              title: `${workshop.title}: ${req.body.title}`,
              message: req.body.content.slice(0, 200),
            })),
          );
        }
        await enqueueOutboxEvent('announcement.posted', {
          announcementId: announcement._id.toString(),
          workshopId,
          recipientCount: regs.length,
        });

        res.status(201).json(announcement);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/workshops/:workshopId/announcements',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        await requireWorkshopAccess(workshopId, req.actor!);
        const items = await AnnouncementModel.find({ workshopId, deletedAt: null })
          .sort({ createdAt: -1 })
          .limit(50)
          .lean();
        res.json({ items });
      } catch (err) {
        next(err);
      }
    },
  );

  // Notifications
  router.get('/notifications', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const items = await NotificationModel.find({ userId: req.actor!.userId })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/notifications/unread-count',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const count = await NotificationModel.countDocuments({
          userId: req.actor!.userId,
          isRead: false,
        });
        res.json({ count });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/notifications/:id/read',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const id = assertValidObjectId(String(req.params.id), 'notificationId');
        await NotificationModel.findOneAndUpdate(
          { _id: id, userId: req.actor!.userId },
          { $set: { isRead: true } },
        );
        res.json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/notifications/read-all',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        await NotificationModel.updateMany(
          { userId: req.actor!.userId, isRead: false },
          { $set: { isRead: true } },
        );
        res.json({ status: 'ok' });
      } catch (err) {
        next(err);
      }
    },
  );

  // Unified Feedback (atomically updates BOTH Workshop and OrganizerSettings ratings)
  router.post(
    '/workshops/:workshopId/feedback',
    requireAuth,
    validateBody(SubmitFeedbackSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null });
        if (!workshop) {
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        }

        const reg = await RegistrationModel.findOne({
          userId: req.actor!.userId,
          workshopId: workshop._id,
          status: 'confirmed',
        });
        if (!reg) {
          throw new AppError({
            status: 403,
            code: 'NOT_REGISTERED',
            title: 'Not registered for this workshop',
          });
        }

        const feedback = await FeedbackModel.create({
          orgId: workshop.orgId,
          workshopId: workshop._id,
          organizerId: workshop.organizerId,
          userId: req.actor!.userId,
          workshopRating: req.body.workshopRating,
          organizerRating: req.body.organizerRating,
          workshopComment: req.body.workshopComment,
          organizerComment: req.body.organizerComment,
        });

        const [wsStats, orgStats] = await Promise.all([
          FeedbackModel.aggregate([
            { $match: { workshopId: workshop._id } },
            { $group: { _id: null, avg: { $avg: '$workshopRating' }, count: { $sum: 1 } } },
          ]),
          FeedbackModel.aggregate([
            { $match: { organizerId: workshop.organizerId } },
            { $group: { _id: null, avg: { $avg: '$organizerRating' }, count: { $sum: 1 } } },
          ]),
        ]);

        if (wsStats[0]) {
          await WorkshopModel.findByIdAndUpdate(workshop._id, {
            $set: {
              averageRating: Math.round(wsStats[0].avg * 10) / 10,
              totalRatings: wsStats[0].count,
            },
          });
        }
        if (orgStats[0]) {
          await OrganizerSettingsModel.findOneAndUpdate(
            { userId: workshop.organizerId },
            {
              $set: {
                rating: Math.round(orgStats[0].avg * 10) / 10,
                totalRatings: orgStats[0].count,
              },
            },
          );
        }

        res.status(201).json(feedback);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/workshops/:workshopId/feedback/me',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const feedback = await FeedbackModel.findOne({
          workshopId,
          userId: req.actor!.userId,
        }).lean();
        res.json({ feedback: feedback ?? null });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/workshops/:workshopId/feedback/summary', async (req, res, next) => {
    try {
      const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
      const [agg] = await FeedbackModel.aggregate<{
        _id: null;
        totalCount: number;
        sumRating: number;
        r1: number;
        r2: number;
        r3: number;
        r4: number;
        r5: number;
      }>([
        { $match: { workshopId: new mongoose.Types.ObjectId(workshopId) } },
        {
          $group: {
            _id: null,
            totalCount: { $sum: 1 },
            sumRating: { $sum: '$workshopRating' },
            r1: { $sum: { $cond: [{ $eq: ['$workshopRating', 1] }, 1, 0] } },
            r2: { $sum: { $cond: [{ $eq: ['$workshopRating', 2] }, 1, 0] } },
            r3: { $sum: { $cond: [{ $eq: ['$workshopRating', 3] }, 1, 0] } },
            r4: { $sum: { $cond: [{ $eq: ['$workshopRating', 4] }, 1, 0] } },
            r5: { $sum: { $cond: [{ $eq: ['$workshopRating', 5] }, 1, 0] } },
          },
        },
      ]);
      const distribution: Record<number, number> = {
        5: agg?.r5 ?? 0,
        4: agg?.r4 ?? 0,
        3: agg?.r3 ?? 0,
        2: agg?.r2 ?? 0,
        1: agg?.r1 ?? 0,
      };
      const totalCount = agg?.totalCount ?? 0;
      const averageRating =
        totalCount > 0 ? Math.round((agg!.sumRating / totalCount) * 10) / 10 : 0;
      res.json({ averageRating, totalCount, distribution });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
