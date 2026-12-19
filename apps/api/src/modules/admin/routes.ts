import mongoose from 'mongoose';
import { Router } from 'express';
import { ReviewOrganizerRequestSchema, UpdateAppSettingsSchema } from '@kalvi/contracts';
import { validateBody } from '../../common/validate.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { AuditLogModel, recordAudit } from '../audit/schema.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { ReportModel } from '../community/schema.js';
import { RegistrationModel } from '../registrations/schema.js';
import { UserModel } from '../users/schema.js';
import { OrganizerSettingsModel, WorkshopModel } from '../workshops/schema.js';
import { AppSettingsModel } from './schema.js';

export function createAdminRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.use(requireAuth, requirePolicy('admin:access'));

  router.get('/stats', async (_req, res, next) => {
    try {
      const [users, organizers, workshops, registrations, pendingOrganizers, openReports] =
        await Promise.all([
          UserModel.countDocuments({ role: 'participant', deletedAt: null }),
          UserModel.countDocuments({ role: 'organizer', deletedAt: null }),
          WorkshopModel.countDocuments({ deletedAt: null }),
          RegistrationModel.countDocuments({ status: 'confirmed' }),
          UserModel.countDocuments({ organizerRequestStatus: 'pending', deletedAt: null }),
          ReportModel.countDocuments({ status: 'open' }),
        ]);
      res.json({ users, organizers, workshops, registrations, pendingOrganizers, openReports });
    } catch (err) {
      next(err);
    }
  });

  router.get('/settings', async (_req, res, next) => {
    try {
      const settings = await AppSettingsModel.findByIdAndUpdate(
        'global',
        { $setOnInsert: { _id: 'global' } },
        { upsert: true, returnDocument: 'after' },
      );
      res.json(settings);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/settings',
    validateBody(UpdateAppSettingsSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const settings = await AppSettingsModel.findByIdAndUpdate(
          'global',
          { $set: req.body },
          { upsert: true, returnDocument: 'after' },
        );
        await recordAudit({
          orgId: new mongoose.Types.ObjectId(req.actor!.orgId),
          actorId: new mongoose.Types.ObjectId(req.actor!.userId),
          action: 'admin.settings_updated',
          targetType: 'app_settings',
          targetId: 'global',
          ip: req.ip || '',
          metadata: req.body,
        });
        res.json(settings);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/organizer-requests', async (_req, res, next) => {
    try {
      const pending = await UserModel.find({
        organizerRequestStatus: 'pending',
        deletedAt: null,
      })
        .select('email name username createdAt organizerRequestStatus')
        .lean();
      res.json({ items: pending });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/organizer-requests/:userId/review',
    validateBody(ReviewOrganizerRequestSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = assertValidObjectId(String(req.params.userId), 'userId');
        const user = await UserModel.findOne({ _id: userId, deletedAt: null });
        if (!user)
          throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });

        user.organizerRequestStatus = req.body.decision;
        if (req.body.decision === 'approved') {
          user.role = 'organizer';
          await OrganizerSettingsModel.findOneAndUpdate(
            { userId: user._id },
            {
              $set: {
                orgId: user.orgId,
                isActive: true,
                canHostPhysicalEvents: req.body.canHostPhysicalEvents,
              },
            },
            { upsert: true, returnDocument: 'after' },
          );
        }
        await user.save();

        await recordAudit({
          orgId: user.orgId,
          actorId: new mongoose.Types.ObjectId(req.actor!.userId),
          action: `admin.organizer_${req.body.decision}`,
          targetType: 'user',
          targetId: user._id.toString(),
          ip: req.ip || '',
          metadata: { canHostPhysicalEvents: req.body.canHostPhysicalEvents },
        });
        res.json({
          userId: user._id.toString(),
          status: user.organizerRequestStatus,
          role: user.role,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/audit', async (_req, res, next) => {
    try {
      const logs = await AuditLogModel.find().sort({ createdAt: -1 }).limit(100).lean();
      res.json({ items: logs });
    } catch (err) {
      next(err);
    }
  });

  router.get('/reports', async (_req, res, next) => {
    try {
      const items = await ReportModel.find({ status: 'open' })
        .populate('postId', 'content type')
        .populate('reporterId', 'name email')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
