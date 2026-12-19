import { Router } from 'express';
import { createRequireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { RegistrationModel } from '../registrations/schema.js';
import { UserModel } from '../users/schema.js';
import { WorkshopModel } from '../workshops/schema.js';
import { rankWorkshops } from './service.js';

export function createRecommendationsRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await UserModel.findById(req.actor!.userId).select('interests language').lean();
      const [regs, workshops] = await Promise.all([
        RegistrationModel.find({ userId: req.actor!.userId, status: 'confirmed' })
          .populate('workshopId', 'topics')
          .lean(),
        WorkshopModel.find({ status: 'published', deletedAt: null }).limit(100).lean(),
      ]);

      const attendedTopics: string[] = [];
      const registeredWorkshopIds: string[] = [];
      for (const r of regs) {
        const ws = r.workshopId as unknown as {
          _id?: { toString(): string };
          topics?: string[];
        } | null;
        if (ws?._id) registeredWorkshopIds.push(ws._id.toString());
        if (ws?.topics) attendedTopics.push(...ws.topics);
      }

      const items = rankWorkshops(
        {
          interests: user?.interests ?? [],
          attendedTopics: [...new Set(attendedTopics)],
          registeredWorkshopIds,
          preferredLanguage: user?.language ?? 'en',
        },
        workshops.map((w) => ({
          id: w._id.toString(),
          title: w.title,
          topics: w.topics,
          mode: w.mode,
          capacity: w.capacity,
          confirmedCount: w.confirmedCount,
          recentRegistrations14d: w.confirmedCount,
          startsAt: w.startDate,
        })),
      ).slice(0, 10);

      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
