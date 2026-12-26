import { Router } from 'express';
import type { Types } from 'mongoose';
import { z } from 'zod';
import { HttpUrlSchema } from '@kalvi/contracts';
import { validateBody } from '../../common/validate.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import {
  createOptionalAuth,
  createRequireAuth,
  requirePolicy,
  type AuthenticatedRequest,
} from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { isWorkshopManager, requireWorkshopAccess } from '../registrations/access.js';
import { RegistrationModel } from '../registrations/schema.js';
import { WorkshopModel } from '../workshops/schema.js';
import { CourseModuleModel, LearningPathModel, LessonProgressModel } from './schema.js';

const ObjectIdString = z.string().regex(/^[a-f0-9]{24}$/i);

const OutlineSchema = z.object({
  modules: z
    .array(
      z.object({
        id: ObjectIdString.optional(),
        title: z.string().trim().min(2).max(160),
        lessons: z
          .array(
            z.object({
              id: ObjectIdString.optional(),
              title: z.string().trim().min(2).max(160),
              content: z.string().trim().max(5000).default(''),
              linkUrl: HttpUrlSchema.or(z.literal('')).default(''),
              minutes: z.coerce.number().int().min(1).max(600).default(5),
            }),
          )
          .max(50),
      }),
    )
    .max(30),
});

const PathSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).default(''),
  workshopIds: z.array(ObjectIdString).min(1).max(20),
});

const percent = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0);

/** Lesson totals and a user's completed lessons for a set of workshops. */
async function progressFor(
  userId: string | undefined,
  workshopIds: Array<string | Types.ObjectId>,
) {
  const [modules, done] = await Promise.all([
    CourseModuleModel.find({ workshopId: { $in: workshopIds } })
      .sort({ order: 1 })
      .lean(),
    userId
      ? LessonProgressModel.find({ userId, workshopId: { $in: workshopIds } })
          .sort({ updatedAt: -1 })
          .lean()
      : Promise.resolve([]),
  ]);
  const completed = new Set(done.map((d) => d.lessonId.toString()));
  return {
    lastActivity: done,
    of(workshopId: string) {
      const lessons = modules
        .filter((m) => m.workshopId.toString() === workshopId)
        .flatMap((m) => m.lessons);
      const count = lessons.filter((l) => completed.has(l._id.toString())).length;
      const next = lessons.find((l) => !completed.has(l._id.toString()));
      return {
        total: lessons.length,
        completed: count,
        percent: percent(count, lessons.length),
        nextLesson: next ? { id: next._id.toString(), title: next.title } : null,
      };
    },
  };
}

export function createCoursesRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const optionalAuth = createOptionalAuth(authService);

  async function outline(workshopId: string, userId: string) {
    const [modules, done] = await Promise.all([
      CourseModuleModel.find({ workshopId }).sort({ order: 1 }).lean(),
      LessonProgressModel.find({ workshopId, userId }).lean(),
    ]);
    const completed = new Set(done.map((d) => d.lessonId.toString()));
    return modules.map((m) => ({
      id: m._id.toString(),
      title: m.title,
      lessons: m.lessons.map((l) => ({
        id: l._id.toString(),
        title: l.title,
        content: l.content,
        linkUrl: l.linkUrl,
        minutes: l.minutes,
        completed: completed.has(l._id.toString()),
      })),
    }));
  }

  router.get(
    '/workshops/:workshopId/outline',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const { isManager } = await requireWorkshopAccess(workshopId, req.actor!);
        res.json({ canManage: isManager, modules: await outline(workshopId, req.actor!.userId) });
      } catch (err) {
        next(err);
      }
    },
  );

  // The organizer saves the whole outline at once; existing ids are kept so progress survives edits.
  router.put(
    '/workshops/:workshopId/outline',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(OutlineSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const { isManager } = await requireWorkshopAccess(workshopId, req.actor!);
        if (!isManager) {
          throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Not your workshop' });
        }
        const input = req.body as z.infer<typeof OutlineSchema>;
        const existing = await CourseModuleModel.find({ workshopId });
        const kept = new Set<string>();
        for (const [order, item] of input.modules.entries()) {
          const doc =
            existing.find((m) => m._id.toString() === item.id) ??
            new CourseModuleModel({ workshopId });
          const known = new Set(doc.lessons.map((l) => l._id.toString()));
          doc.set({
            title: item.title,
            order,
            lessons: item.lessons.map(({ id, ...lesson }) => ({
              ...lesson,
              ...(id && known.has(id) ? { _id: id } : {}),
            })),
          });
          await doc.save();
          kept.add(doc._id.toString());
        }
        await CourseModuleModel.deleteMany({
          _id: { $in: existing.filter((m) => !kept.has(m._id.toString())).map((m) => m._id) },
        });
        res.json({ canManage: true, modules: await outline(workshopId, req.actor!.userId) });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/workshops/:workshopId/lessons/:lessonId/progress',
    requireAuth,
    validateBody(z.object({ completed: z.boolean() })),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const lessonId = assertValidObjectId(String(req.params.lessonId), 'lessonId');
        await requireWorkshopAccess(workshopId, req.actor!);
        if (!(await CourseModuleModel.exists({ workshopId, 'lessons._id': lessonId }))) {
          throw new AppError({ status: 404, code: 'LESSON_NOT_FOUND', title: 'Lesson not found' });
        }
        const key = { userId: req.actor!.userId, lessonId };
        if (req.body.completed) {
          await LessonProgressModel.updateOne(key, { $set: { workshopId } }, { upsert: true });
        } else {
          await LessonProgressModel.deleteOne(key);
        }
        const progress = await progressFor(req.actor!.userId, [workshopId]);
        res.json(progress.of(workshopId));
      } catch (err) {
        next(err);
      }
    },
  );

  // "Continue learning": joined workshops that have lessons, most recently studied first.
  router.get('/continue', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.actor!.userId;
      const ids = await RegistrationModel.find({ userId, status: 'confirmed' }).distinct(
        'workshopId',
      );
      const [workshops, progress] = await Promise.all([
        WorkshopModel.find({ _id: { $in: ids }, deletedAt: null })
          .select('title')
          .lean(),
        progressFor(userId, ids),
      ]);
      const recent = progress.lastActivity.map((d) => d.workshopId.toString());
      const rank = (id: string) => {
        const i = recent.indexOf(id);
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
      };
      const items = workshops
        .map((w) => ({
          workshopId: w._id.toString(),
          title: w.title,
          ...progress.of(w._id.toString()),
        }))
        .filter((w) => w.total > 0)
        .sort((a, b) => rank(a.workshopId) - rank(b.workshopId));
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/paths', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const paths = await LearningPathModel.find().sort({ createdAt: -1 }).limit(50).lean();
      const ids = paths.flatMap((p) => p.workshopIds);
      const [workshops, progress] = await Promise.all([
        // Drafts never appear in public lists.
        WorkshopModel.find({ _id: { $in: ids }, deletedAt: null, status: { $ne: 'draft' } })
          .select('title')
          .lean(),
        progressFor(req.actor?.userId, ids),
      ]);
      const titles = new Map(workshops.map((w) => [w._id.toString(), w.title]));
      res.json({
        items: paths.map((p) => {
          const steps = p.workshopIds
            .map(String)
            .filter((id) => titles.has(id))
            .map((id) => ({ workshopId: id, title: titles.get(id)!, ...progress.of(id) }));
          const total = steps.reduce((n, s) => n + s.total, 0);
          const done = steps.reduce((n, s) => n + s.completed, 0);
          return {
            id: p._id.toString(),
            title: p.title,
            description: p.description,
            canManage: isWorkshopManager(req.actor, { organizerId: p.createdBy }),
            percent: percent(done, total),
            steps,
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  async function pathWorkshops(ids: string[]) {
    const unique = [...new Set(ids)];
    const found = await WorkshopModel.countDocuments({
      _id: { $in: unique },
      deletedAt: null,
      status: { $ne: 'draft' },
    });
    if (found !== unique.length) {
      throw new AppError({
        status: 400,
        code: 'INVALID_WORKSHOPS',
        title: 'Choose published workshops only',
      });
    }
    return unique;
  }

  async function ownedPath(req: AuthenticatedRequest) {
    const path = await LearningPathModel.findById(
      assertValidObjectId(String(req.params.pathId), 'pathId'),
    );
    if (!path) {
      throw new AppError({ status: 404, code: 'PATH_NOT_FOUND', title: 'Path not found' });
    }
    if (!isWorkshopManager(req.actor, { organizerId: path.createdBy })) {
      throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Not your learning path' });
    }
    return path;
  }

  router.post(
    '/paths',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(PathSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const path = await LearningPathModel.create({
          ...req.body,
          workshopIds: await pathWorkshops(req.body.workshopIds),
          orgId: req.actor!.orgId,
          createdBy: req.actor!.userId,
        });
        res.status(201).json({ id: path._id.toString() });
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/paths/:pathId',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(PathSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const path = await ownedPath(req);
        path.set({ ...req.body, workshopIds: await pathWorkshops(req.body.workshopIds) });
        await path.save();
        res.json({ id: path._id.toString() });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/paths/:pathId',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        await (await ownedPath(req)).deleteOne();
        res.json({ status: 'deleted' });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
