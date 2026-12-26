import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../../common/validate.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { enqueueOutboxEvent } from '../../platform/outbox.js';
import {
  createOptionalAuth,
  createRequireAuth,
  requirePolicy,
  type AuthenticatedRequest,
} from '../auth/middleware.js';
import { RegistrationModel } from '../registrations/schema.js';
import { isWorkshopManager, requireWorkshopAccess } from '../registrations/access.js';
import type { AuthService } from '../auth/service.js';
import { WorkshopModel } from '../workshops/schema.js';
import { CommunityPostModel, ReportModel } from './schema.js';

const CreatePostSchema = z.object({
  workshopId: z.string().nullable().default(null),
  parentPostId: z.string().nullable().default(null),
  type: z.enum(['question', 'discussion', 'announcement']).default('question'),
  content: z.string().trim().min(2).max(4000),
});

const ReportPostSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

const AcceptAnswerSchema = z.object({
  answerPostId: z.string().min(1),
});

type Actor = NonNullable<AuthenticatedRequest['actor']>;

const notFound = () =>
  new AppError({ status: 404, code: 'POST_NOT_FOUND', title: 'Post not found' });
const forbidden = (title: string) => new AppError({ status: 403, code: 'FORBIDDEN', title });

/** Loads a post and, for workshop boards, checks that the actor belongs to that workshop. */
async function loadPost(postId: string, actor: Actor | undefined) {
  const post = await CommunityPostModel.findOne({
    _id: assertValidObjectId(postId, 'postId'),
    deletedAt: null,
  });
  if (!post) throw notFound();
  let isManager = actor?.role === 'admin';
  if (post.workshopId) {
    // Private boards look identical to missing ones for signed-out visitors.
    if (!actor) throw notFound();
    ({ isManager } = await requireWorkshopAccess(post.workshopId.toString(), actor));
  }
  return { post, isManager };
}

function present<T extends { helpfulUserIds?: unknown[] }>(post: T, actor: Actor | undefined) {
  const { helpfulUserIds = [], ...rest } = post;
  return {
    ...rest,
    helpfulCount: helpfulUserIds.length,
    helpfulByMe: Boolean(actor && helpfulUserIds.some((id) => String(id) === actor.userId)),
  };
}

export function createCommunityRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const optionalAuth = createOptionalAuth(authService);

  // Boards the signed-in person can use: workshops they run or are registered in.
  router.get('/boards', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const joined = await RegistrationModel.find({
        userId: req.actor!.userId,
        status: 'confirmed',
      }).distinct('workshopId');
      const workshops = await WorkshopModel.find({
        deletedAt: null,
        $or: [{ _id: { $in: joined } }, { organizerId: req.actor!.userId }],
      })
        .select('title titleTa organizerId')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();
      res.json({
        items: workshops.map((w) => ({
          _id: w._id,
          title: w.title,
          titleTa: (w as { titleTa?: string }).titleTa ?? '',
          isManager: isWorkshopManager(req.actor, w),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/posts',
    requireAuth,
    validateBody(CreatePostSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const actor = req.actor!;
        let workshopId: string | null = null;
        let parentPostId: string | null = null;
        let isManager = actor.role === 'admin';
        if (req.body.parentPostId) {
          // A reply always lives on its question's board, whatever the client sends.
          const parent = await loadPost(req.body.parentPostId, actor);
          if (parent.post.parentPostId) {
            throw new AppError({
              status: 400,
              code: 'NESTED_REPLY',
              title: 'Reply to the question, not to another reply',
            });
          }
          parentPostId = parent.post._id.toString();
          workshopId = parent.post.workshopId?.toString() ?? null;
          isManager = parent.isManager;
        } else if (req.body.workshopId) {
          workshopId = assertValidObjectId(req.body.workshopId, 'workshopId');
          ({ isManager } = await requireWorkshopAccess(workshopId, actor));
        }
        if (req.body.type === 'announcement' && !isManager) {
          throw forbidden('Only organizers can post announcements');
        }

        const post = await CommunityPostModel.create({
          orgId: actor.orgId,
          workshopId,
          authorId: actor.userId,
          parentPostId,
          type: req.body.type,
          content: req.body.content,
        });
        await enqueueOutboxEvent('community.post_created', {
          postId: post._id.toString(),
          workshopId,
        });
        res.status(201).json(post);
      } catch (err) {
        next(err);
      }
    },
  );

  // Without workshopId this is the public board; a workshop board is members only.
  router.get('/posts', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const filter: Record<string, unknown> = {
        parentPostId: null,
        deletedAt: null,
        workshopId: null,
      };
      let canManage = req.actor?.role === 'admin';
      if (typeof req.query.workshopId === 'string' && req.query.workshopId) {
        const workshopId = assertValidObjectId(req.query.workshopId, 'workshopId');
        if (!req.actor) throw forbidden('Sign in to see this board');
        ({ isManager: canManage } = await requireWorkshopAccess(workshopId, req.actor));
        filter.workshopId = workshopId;
      }
      if (typeof req.query.type === 'string' && req.query.type) {
        filter.type = String(req.query.type);
      }
      const items = await CommunityPostModel.find(filter)
        .populate('authorId', 'name username role')
        .sort({ pinned: -1, createdAt: -1 })
        .limit(50)
        .lean();
      const counts = await CommunityPostModel.aggregate<{
        _id: mongoose.Types.ObjectId;
        n: number;
      }>([
        { $match: { parentPostId: { $in: items.map((p) => p._id) }, deletedAt: null } },
        { $group: { _id: '$parentPostId', n: { $sum: 1 } } },
      ]);
      const replies = new Map(counts.map((c) => [c._id.toString(), c.n]));
      res.json({
        canManage,
        items: items.map((p) => ({
          ...present(p, req.actor),
          replyCount: replies.get(p._id.toString()) ?? 0,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/posts/:postId/replies',
    optionalAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { post } = await loadPost(String(req.params.postId), req.actor);
        const items = await CommunityPostModel.find({ parentPostId: post._id, deletedAt: null })
          .populate('authorId', 'name username role')
          .sort({ createdAt: 1 })
          .limit(200)
          .lean();
        res.json({ items: items.map((p) => present(p, req.actor)) });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/posts/:postId/helpful',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { post } = await loadPost(String(req.params.postId), req.actor);
        const userId = req.actor!.userId;
        const marked = post.helpfulUserIds.some((id) => id.toString() === userId);
        const updated = await CommunityPostModel.findByIdAndUpdate(
          post._id,
          marked
            ? { $pull: { helpfulUserIds: userId } }
            : { $addToSet: { helpfulUserIds: userId } },
          { returnDocument: 'after' },
        );
        res.json({ helpfulCount: updated?.helpfulUserIds.length ?? 0, helpfulByMe: !marked });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/posts/:postId/accept',
    requireAuth,
    validateBody(AcceptAnswerSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { post, isManager } = await loadPost(String(req.params.postId), req.actor);
        if (!isManager && post.authorId.toString() !== req.actor!.userId) {
          throw forbidden('Only the person who asked or an organizer can accept an answer');
        }
        const answerId = assertValidObjectId(req.body.answerPostId, 'answerPostId');
        const isReply = await CommunityPostModel.exists({
          _id: answerId,
          parentPostId: post._id,
          deletedAt: null,
        });
        if (!isReply) throw notFound();
        post.acceptedAnswerId = new mongoose.Types.ObjectId(answerId);
        await post.save();
        res.json({ acceptedAnswerId: answerId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/posts/:postId/pin', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { post, isManager } = await loadPost(String(req.params.postId), req.actor);
      if (!isManager) throw forbidden('Only organizers can pin posts');
      post.pinned = !post.pinned;
      await post.save();
      res.json({ pinned: post.pinned });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/posts/:postId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { post, isManager } = await loadPost(String(req.params.postId), req.actor);
      if (!isManager && post.authorId.toString() !== req.actor!.userId) {
        throw forbidden('You can only delete your own posts');
      }
      post.deletedAt = new Date();
      await post.save();
      if (post.parentPostId) {
        await CommunityPostModel.updateOne(
          { _id: post.parentPostId, acceptedAnswerId: post._id },
          { $set: { acceptedAnswerId: null } },
        );
      }
      await ReportModel.updateMany({ postId: post._id, status: 'open' }, { status: 'resolved' });
      res.json({ status: 'deleted' });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/posts/:postId/report',
    requireAuth,
    validateBody(ReportPostSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { post } = await loadPost(String(req.params.postId), req.actor);
        const report = await ReportModel.findOneAndUpdate(
          { postId: post._id, reporterId: req.actor!.userId, status: 'open' },
          { $set: { reason: req.body.reason } },
          { upsert: true, returnDocument: 'after' },
        );
        res.status(201).json(report);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/reports/:reportId/dismiss',
    requireAuth,
    requirePolicy('admin:access'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const reportId = assertValidObjectId(String(req.params.reportId), 'reportId');
        await ReportModel.updateOne({ _id: reportId }, { status: 'dismissed' });
        res.json({ status: 'dismissed' });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
