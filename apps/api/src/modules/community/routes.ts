import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../../common/validate.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { enqueueOutboxEvent } from '../../platform/outbox.js';
import { createRequireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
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

export function createCommunityRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.post(
    '/posts',
    requireAuth,
    validateBody(CreatePostSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        let workshopId: string | null = null;
        if (req.body.workshopId) {
          workshopId = assertValidObjectId(req.body.workshopId, 'workshopId');
          const exists = await WorkshopModel.exists({ _id: workshopId, deletedAt: null });
          if (!exists)
            throw new AppError({
              status: 404,
              code: 'WORKSHOP_NOT_FOUND',
              title: 'Workshop not found',
            });
        }
        let parentPostId: string | null = null;
        if (req.body.parentPostId) {
          parentPostId = assertValidObjectId(req.body.parentPostId, 'parentPostId');
          const parent = await CommunityPostModel.findOne({ _id: parentPostId, deletedAt: null });
          if (!parent)
            throw new AppError({
              status: 404,
              code: 'POST_NOT_FOUND',
              title: 'Parent post not found',
            });
        }

        const post = await CommunityPostModel.create({
          orgId: req.actor!.orgId,
          workshopId,
          authorId: req.actor!.userId,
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

  router.get('/posts', async (req, res, next) => {
    try {
      const filter: Record<string, unknown> = { parentPostId: null, deletedAt: null };
      if (typeof req.query.workshopId === 'string' && req.query.workshopId) {
        filter.workshopId = assertValidObjectId(req.query.workshopId, 'workshopId');
      }
      if (typeof req.query.type === 'string' && req.query.type) {
        filter.type = req.query.type;
      }
      const items = await CommunityPostModel.find(filter)
        .populate('authorId', 'name username role')
        .sort({ pinned: -1, createdAt: -1 })
        .limit(50)
        .lean();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/posts/:postId/replies', async (req, res, next) => {
    try {
      const postId = assertValidObjectId(String(req.params.postId), 'postId');
      const items = await CommunityPostModel.find({ parentPostId: postId, deletedAt: null })
        .populate('authorId', 'name username role')
        .sort({ createdAt: 1 })
        .lean();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/posts/:postId/helpful',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const postId = assertValidObjectId(String(req.params.postId), 'postId');
        const post = await CommunityPostModel.findOneAndUpdate(
          { _id: postId, deletedAt: null },
          { $addToSet: { helpfulUserIds: req.actor!.userId } },
          { returnDocument: 'after' },
        );
        if (!post)
          throw new AppError({ status: 404, code: 'POST_NOT_FOUND', title: 'Post not found' });
        res.json({ helpfulCount: post.helpfulUserIds.length });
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
        const postId = assertValidObjectId(String(req.params.postId), 'postId');
        const answerId = assertValidObjectId(req.body.answerPostId, 'answerPostId');
        const post = await CommunityPostModel.findOne({ _id: postId, deletedAt: null });
        if (!post)
          throw new AppError({ status: 404, code: 'POST_NOT_FOUND', title: 'Post not found' });
        if (post.authorId.toString() !== req.actor!.userId && req.actor!.role !== 'admin') {
          throw new AppError({
            status: 403,
            code: 'FORBIDDEN',
            title: 'Only the author or admin can accept an answer',
          });
        }
        post.acceptedAnswerId = new mongoose.Types.ObjectId(answerId);
        await post.save();
        res.json({ acceptedAnswerId: answerId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/posts/:postId/report',
    requireAuth,
    validateBody(ReportPostSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const postId = assertValidObjectId(String(req.params.postId), 'postId');
        const exists = await CommunityPostModel.exists({ _id: postId, deletedAt: null });
        if (!exists)
          throw new AppError({ status: 404, code: 'POST_NOT_FOUND', title: 'Post not found' });
        const report = await ReportModel.create({
          postId,
          reporterId: req.actor!.userId,
          reason: req.body.reason,
        });
        res.status(201).json(report);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
