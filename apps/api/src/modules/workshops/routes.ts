import { Router } from 'express';
import { CreateSessionSchema, CreateWorkshopSchema, UpdateWorkshopSchema } from '@kalvi/contracts';
import { validateBody } from '../../common/validate.js';
import { AppError, assertValidObjectId, escapeRegex } from '../../lib/errors.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import { createOptionalAuth } from '../auth/optionalAuth.js';
import type { AuthService } from '../auth/service.js';
import { isConfirmedParticipant, isWorkshopManager } from '../registrations/access.js';
import { promoteWaitlistIntoFreeSeats } from '../registrations/waitlist.js';
import { OrganizerSettingsModel, SessionModel, WorkshopModel } from './schema.js';

const PUBLIC_STATUSES = ['published', 'completed'] as const;

export function createWorkshopsRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const optionalAuth = createOptionalAuth(authService);

  /** Meeting links are only for the people who may join. */
  const serializeSessions = (
    sessions: Array<{ toJSON: () => Record<string, unknown> }>,
    canSeeLinks: boolean,
  ) =>
    sessions.map((s) => {
      const json = s.toJSON();
      const hasMeetingLink = Boolean(json.meetingLink);
      if (!canSeeLinks) delete json.meetingLink;
      return { ...json, hasMeetingLink };
    });

  router.get('/', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit ?? 20) || 20, 1), 100);
      const actor = req.actor;
      const filter: Record<string, unknown> = { deletedAt: null };
      if (typeof req.query.mode === 'string' && req.query.mode) filter.mode = req.query.mode;
      let organizerId: string | undefined;
      if (typeof req.query.organizerId === 'string' && req.query.organizerId) {
        organizerId = assertValidObjectId(req.query.organizerId, 'organizerId');
        filter.organizerId = organizerId;
      }

      // Drafts and cancelled workshops are only visible to admins and to their own organizer.
      const seesEverything =
        actor?.role === 'admin' || (actor !== undefined && organizerId === actor.userId);
      const requestedStatus = typeof req.query.status === 'string' ? req.query.status : '';
      if (seesEverything) {
        if (requestedStatus) filter.status = requestedStatus;
      } else if (requestedStatus) {
        if (!(PUBLIC_STATUSES as readonly string[]).includes(requestedStatus)) {
          res.json({ items: [], total: 0 });
          return;
        }
        filter.status = requestedStatus;
      } else {
        filter.status = { $in: PUBLIC_STATUSES };
      }
      if (typeof req.query.search === 'string' && req.query.search.trim()) {
        const safe = new RegExp(escapeRegex(req.query.search.trim()), 'i');
        filter.$or = [{ title: safe }, { description: safe }, { topics: safe }];
      }

      const [items, total] = await Promise.all([
        WorkshopModel.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
        WorkshopModel.countDocuments(filter),
      ]);
      // Only anonymous responses are safe to share; signed-in responses keep the default no-store.
      res.setHeader('Vary', 'Authorization');
      if (!req.headers.authorization) res.setHeader('Cache-Control', 'public, max-age=15');
      res.json({ items, total });
    } catch (err) {
      next(err);
    }
  });

  /** Loads a workshop for the current viewer, hiding drafts from everyone but owner/admin. */
  async function loadVisibleWorkshop(id: string, actor: AuthenticatedRequest['actor']) {
    const workshop = await WorkshopModel.findOne({ _id: id, deletedAt: null });
    const notFound = new AppError({
      status: 404,
      code: 'WORKSHOP_NOT_FOUND',
      title: 'Workshop not found',
    });
    if (!workshop) throw notFound;

    const isManager = isWorkshopManager(actor, workshop);
    const isParticipant =
      !isManager && actor
        ? await isConfirmedParticipant(actor.userId, workshop._id.toString())
        : false;
    const isPublic = (PUBLIC_STATUSES as readonly string[]).includes(workshop.status);
    // Registered learners can still see a workshop that was later cancelled.
    if (!isPublic && !isManager && !isParticipant) throw notFound;
    return { workshop, canSeeLinks: isManager || isParticipant };
  }

  router.get('/:id', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = assertValidObjectId(String(req.params.id), 'workshopId');
      const { workshop, canSeeLinks } = await loadVisibleWorkshop(id, req.actor);
      const sessions = await SessionModel.find({ workshopId: workshop._id, deletedAt: null }).sort({
        startTime: 1,
      });
      res.json({ workshop, sessions: serializeSessions(sessions, canSeeLinks) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/sessions', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = assertValidObjectId(String(req.params.id), 'workshopId');
      const { workshop, canSeeLinks } = await loadVisibleWorkshop(id, req.actor);
      const sessions = await SessionModel.find({ workshopId: workshop._id, deletedAt: null }).sort({
        startTime: 1,
      });
      res.json({ items: serializeSessions(sessions, canSeeLinks) });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requireAuth,
    requirePolicy('workshop:create'),
    validateBody(CreateWorkshopSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const actor = req.actor!;
        const body = req.body;

        if (actor.role === 'organizer') {
          const settings = await OrganizerSettingsModel.findOne({ userId: actor.userId });
          if (settings) {
            if (!settings.isActive) {
              throw new AppError({
                status: 403,
                code: 'ORGANIZER_INACTIVE',
                title: 'Organizer account inactive',
              });
            }
            if (
              (body.mode === 'physical' || body.mode === 'hybrid') &&
              !settings.canHostPhysicalEvents
            ) {
              throw new AppError({
                status: 403,
                code: 'PHYSICAL_NOT_ALLOWED',
                title: 'Physical events not permitted',
              });
            }
            if (body.capacity > settings.maxParticipantsPerWorkshop) {
              throw new AppError({
                status: 400,
                code: 'CAPACITY_EXCEEDS_LIMIT',
                title: 'Capacity exceeds organizer limit',
              });
            }

            const total = await WorkshopModel.countDocuments({
              organizerId: actor.userId,
              deletedAt: null,
            });
            if (total >= settings.maxWorkshopsLimit) {
              throw new AppError({
                status: 429,
                code: 'WORKSHOP_LIMIT_REACHED',
                title: 'Workshop limit reached',
              });
            }

            // Enforce weekly limit (Monday 00:00)
            const now = new Date();
            const day = now.getDay();
            const weekStart = new Date(now);
            weekStart.setDate(now.getDate() + (day === 0 ? -6 : 1 - day));
            weekStart.setHours(0, 0, 0, 0);
            const weekCount = await WorkshopModel.countDocuments({
              organizerId: actor.userId,
              createdAt: { $gte: weekStart },
              deletedAt: null,
            });
            if (weekCount >= settings.maxWorkshopsPerWeek) {
              throw new AppError({
                status: 429,
                code: 'WEEKLY_WORKSHOP_LIMIT',
                title: 'Weekly workshop creation limit reached',
              });
            }

            const monthStart = new Date();
            monthStart.setDate(1);
            monthStart.setHours(0, 0, 0, 0);

            if (body.mode === 'physical' || body.mode === 'hybrid') {
              const physCount = await WorkshopModel.countDocuments({
                organizerId: actor.userId,
                mode: { $in: ['physical', 'hybrid'] },
                createdAt: { $gte: monthStart },
                deletedAt: null,
              });
              if (physCount >= settings.maxPhysicalEventsPerMonth) {
                throw new AppError({
                  status: 429,
                  code: 'MONTHLY_PHYSICAL_LIMIT',
                  title: 'Monthly physical event limit reached',
                });
              }
            } else {
              const onlineCount = await WorkshopModel.countDocuments({
                organizerId: actor.userId,
                mode: 'online',
                createdAt: { $gte: monthStart },
                deletedAt: null,
              });
              if (onlineCount >= settings.maxOnlineEventsPerMonth) {
                throw new AppError({
                  status: 429,
                  code: 'MONTHLY_ONLINE_LIMIT',
                  title: 'Monthly online event limit reached',
                });
              }
            }
          }
        }

        const workshop = await WorkshopModel.create({
          orgId: actor.orgId,
          organizerId: actor.userId,
          title: body.title,
          description: body.description,
          topics: body.topics,
          mode: body.mode,
          venue: body.venue,
          capacity: body.capacity,
          startDate: body.startDate ? new Date(body.startDate) : null,
          endDate: body.endDate ? new Date(body.endDate) : null,
          durationDays: body.durationDays,
          totalClassesCount: body.totalClassesCount,
          status: 'draft',
        });

        res.status(201).json(workshop);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:id',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(UpdateWorkshopSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const id = assertValidObjectId(String(req.params.id), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: id, deletedAt: null });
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

        // Prevent organizers from bypassing physical permission or participant cap via PATCH
        if (req.actor!.role === 'organizer') {
          const settings = await OrganizerSettingsModel.findOne({ userId: req.actor!.userId });
          if (settings) {
            if (
              (req.body.mode === 'physical' || req.body.mode === 'hybrid') &&
              !settings.canHostPhysicalEvents
            ) {
              throw new AppError({
                status: 403,
                code: 'PHYSICAL_NOT_ALLOWED',
                title: 'Physical events not permitted',
              });
            }
            if (
              req.body.capacity !== undefined &&
              req.body.capacity > settings.maxParticipantsPerWorkshop
            ) {
              throw new AppError({
                status: 400,
                code: 'CAPACITY_EXCEEDS_LIMIT',
                title: 'Capacity exceeds organizer limit',
              });
            }
          }
        }

        if (req.body.capacity !== undefined && req.body.capacity < workshop.confirmedCount) {
          throw new AppError({
            status: 400,
            code: 'CAPACITY_BELOW_REGISTRATIONS',
            title: 'Capacity is lower than current registrations',
            message: `${workshop.confirmedCount} learners are already registered; capacity cannot be lower.`,
          });
        }

        const previousCapacity = workshop.capacity;
        const previousStatus = workshop.status;
        Object.assign(workshop, req.body);
        if (req.body.startDate) workshop.startDate = new Date(req.body.startDate);
        if (req.body.endDate) workshop.endDate = new Date(req.body.endDate);
        await workshop.save();

        // New seats (or a workshop that just opened) go to the waitlist first.
        if (
          workshop.status === 'published' &&
          (workshop.capacity > previousCapacity || previousStatus !== 'published')
        ) {
          await promoteWaitlistIntoFreeSeats(workshop._id.toString());
        }
        res.json(await WorkshopModel.findById(workshop._id));
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:id',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const id = assertValidObjectId(String(req.params.id), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: id, deletedAt: null });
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
        workshop.deletedAt = new Date();
        workshop.status = 'cancelled';
        await workshop.save();
        res.json({ status: 'deleted' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/sessions',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(CreateSessionSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const id = assertValidObjectId(String(req.params.id), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: id, deletedAt: null });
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
        const session = await SessionModel.create({
          orgId: workshop.orgId,
          workshopId: workshop._id,
          title: req.body.title,
          description: req.body.description,
          date: new Date(req.body.date),
          startTime: new Date(req.body.startTime),
          endTime: new Date(req.body.endTime),
          meetingLink: req.body.meetingLink ?? '',
          attendanceMode: req.body.attendanceMode,
        });
        res.status(201).json(session);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
