import crypto from 'node:crypto';
import { Router } from 'express';
import {
  CreateAssignmentSchema,
  UpdateAssignmentSchema,
  CreateResourceSchema,
  GradeAssignmentSchema,
  SubmitAssignmentSchema,
} from '@kalvi/contracts';
import { validateBody } from '../../common/validate.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { enqueueOutboxEvent } from '../../platform/outbox.js';
import type { StoragePort } from '../../ports/storage.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { RegistrationModel } from '../registrations/schema.js';
import { WorkshopModel } from '../workshops/schema.js';
import { AssignmentModel, AssignmentSubmissionModel, ResourceModel } from './schema.js';
import { requireWorkshopAccess } from '../registrations/access.js';

async function assertOwner(workshopId: string, actor: NonNullable<AuthenticatedRequest['actor']>) {
  const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null });
  if (!workshop) {
    throw new AppError({ status: 404, code: 'WORKSHOP_NOT_FOUND', title: 'Workshop not found' });
  }
  if (actor.role !== 'admin' && workshop.organizerId.toString() !== actor.userId) {
    throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Not your workshop' });
  }
  return workshop;
}

/** Keeps a safe extension on raw uploads so a downloaded file opens in the right app. */
function fileIn(folder: string, fileName: unknown): string {
  const ext =
    typeof fileName === 'string' ? /\.([A-Za-z0-9]{1,8})$/.exec(fileName)?.[1] : undefined;
  return `${folder}/${crypto.randomUUID()}${ext ? `.${ext.toLowerCase()}` : ''}`;
}

/** Files must live under the workshop's own storage folder, never another workshop's or an arbitrary asset. */
function assertOwnFile(filePublicId: string | null | undefined, workshopId: string): void {
  if (!filePublicId) return;
  const hasTraversal =
    filePublicId.includes('..') || filePublicId.includes('\\') || /%2e|%2f|%5c/i.test(filePublicId);
  if (hasTraversal || !filePublicId.startsWith(`workshops/${workshopId}/`)) {
    throw new AppError({
      status: 400,
      code: 'INVALID_FILE',
      title: 'Invalid file reference',
      message: 'The file does not belong to this workshop.',
    });
  }
}

export function createResourcesRouter(authService: AuthService, storage: StoragePort): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.post(
    '/workshops/:workshopId/resources/upload-ticket',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        await assertOwner(workshopId, req.actor!);
        const ticket = await storage.createSignedUpload({
          folder: `workshops/${workshopId}/resources`,
          publicId: fileIn(`workshops/${workshopId}/resources`, req.body?.fileName),
          resourceType: 'raw',
          maxBytes: 25 * 1024 * 1024,
        });
        res.json(ticket);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/workshops/:workshopId/resources',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(CreateResourceSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const workshop = await assertOwner(workshopId, req.actor!);
        assertOwnFile(req.body.filePublicId, workshopId);
        const resource = await ResourceModel.create({
          orgId: workshop.orgId,
          workshopId: workshop._id,
          type: req.body.type,
          title: req.body.title,
          description: req.body.description,
          externalUrl: req.body.externalUrl ?? '',
          filePublicId: req.body.filePublicId ?? null,
          uploadedBy: req.actor!.userId,
          targetAudience: req.body.targetAudience,
        });
        if (resource.filePublicId && (resource.type === 'pdf' || resource.type === 'doc')) {
          await enqueueOutboxEvent('resource.extract_text', {
            resourceId: resource._id.toString(),
            filePublicId: resource.filePublicId,
          });
        }
        res.status(201).json({
          ...resource.toJSON(),
          downloadUrl: resource.filePublicId
            ? storage.getPublicUrl(resource.filePublicId, 'raw')
            : resource.externalUrl,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/workshops/:workshopId/resources',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        await requireWorkshopAccess(workshopId, req.actor!);
        const items = await ResourceModel.find({ workshopId, deletedAt: null })
          .select('-extractedText')
          .sort({ createdAt: -1 });
        res.json({
          items: items.map((r) => ({
            ...r.toJSON(),
            downloadUrl: r.filePublicId
              ? storage.getPublicUrl(r.filePublicId, 'raw')
              : r.externalUrl,
          })),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/resources/:resourceId',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const resourceId = assertValidObjectId(String(req.params.resourceId), 'resourceId');
        const resource = await ResourceModel.findOne({ _id: resourceId, deletedAt: null });
        if (!resource) {
          throw new AppError({
            status: 404,
            code: 'RESOURCE_NOT_FOUND',
            title: 'Resource not found',
          });
        }
        await assertOwner(resource.workshopId.toString(), req.actor!);
        resource.deletedAt = new Date();
        await resource.save();
        if (resource.filePublicId) {
          await storage.delete(resource.filePublicId, 'raw').catch(() => undefined);
        }
        res.json({ status: 'deleted' });
      } catch (err) {
        next(err);
      }
    },
  );

  async function ownedAssignment(req: AuthenticatedRequest) {
    const assignmentId = assertValidObjectId(String(req.params.assignmentId), 'assignmentId');
    const assignment = await AssignmentModel.findOne({ _id: assignmentId, deletedAt: null });
    if (!assignment) {
      throw new AppError({
        status: 404,
        code: 'ASSIGNMENT_NOT_FOUND',
        title: 'Assignment not found',
      });
    }
    await assertOwner(assignment.workshopId.toString(), req.actor!);
    return assignment;
  }

  router.patch(
    '/assignments/:assignmentId',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(UpdateAssignmentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const assignment = await ownedAssignment(req);
        const { title, description, dueDate, maxScore } = req.body as {
          title?: string;
          description?: string;
          dueDate?: string | null;
          maxScore?: number;
        };
        if (title !== undefined) assignment.title = title;
        if (description !== undefined) assignment.description = description;
        if (dueDate !== undefined) assignment.dueDate = dueDate ? new Date(dueDate) : null;
        if (maxScore !== undefined) assignment.maxScore = maxScore;
        await assignment.save();
        res.json(assignment);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/assignments/:assignmentId',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const assignment = await ownedAssignment(req);
        assignment.deletedAt = new Date();
        await assignment.save();
        res.json({ status: 'deleted' });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/workshops/:workshopId/assignments',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(CreateAssignmentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const workshop = await assertOwner(workshopId, req.actor!);
        const assignment = await AssignmentModel.create({
          orgId: workshop.orgId,
          workshopId: workshop._id,
          title: req.body.title,
          description: req.body.description,
          dueDate: req.body.dueDate ? new Date(req.body.dueDate) : null,
          maxScore: req.body.maxScore,
          createdBy: req.actor!.userId,
        });
        res.status(201).json(assignment);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/workshops/:workshopId/assignments',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        await requireWorkshopAccess(workshopId, req.actor!);
        const items = await AssignmentModel.find({ workshopId, deletedAt: null }).sort({
          createdAt: -1,
        });
        res.json({ items });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/assignments/:assignmentId/submit',
    requireAuth,
    validateBody(SubmitAssignmentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const assignmentId = assertValidObjectId(String(req.params.assignmentId), 'assignmentId');
        const assignment = await AssignmentModel.findOne({ _id: assignmentId, deletedAt: null });
        if (!assignment) {
          throw new AppError({
            status: 404,
            code: 'ASSIGNMENT_NOT_FOUND',
            title: 'Assignment not found',
          });
        }
        const reg = await RegistrationModel.findOne({
          userId: req.actor!.userId,
          workshopId: assignment.workshopId,
          status: 'confirmed',
        });
        if (!reg) {
          throw new AppError({
            status: 403,
            code: 'NOT_REGISTERED',
            title: 'Not registered for this workshop',
          });
        }
        const existingSubmission = await AssignmentSubmissionModel.findOne({
          assignmentId: assignment._id,
          userId: req.actor!.userId,
        }).select('score');
        if (existingSubmission && existingSubmission.score !== null) {
          throw new AppError({
            status: 409,
            code: 'ALREADY_GRADED',
            title: 'Assignment already graded',
            message: 'This submission has already been graded and cannot be overwritten.',
          });
        }
        assertOwnFile(req.body.filePublicId, assignment.workshopId.toString());
        const submission = await AssignmentSubmissionModel.findOneAndUpdate(
          { assignmentId: assignment._id, userId: req.actor!.userId },
          {
            $set: {
              workshopId: assignment.workshopId,
              content: req.body.content,
              filePublicId: req.body.filePublicId ?? null,
              fileName: req.body.fileName ?? '',
              submittedAt: new Date(),
            },
          },
          { upsert: true, returnDocument: 'after' },
        );
        res.status(201).json({
          ...submission.toJSON(),
          downloadUrl: submission.filePublicId
            ? storage.getPublicUrl(submission.filePublicId, 'raw')
            : null,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/assignments/:assignmentId/upload-ticket',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const assignmentId = assertValidObjectId(String(req.params.assignmentId), 'assignmentId');
        const assignment = await AssignmentModel.findOne({ _id: assignmentId, deletedAt: null });
        if (!assignment) {
          throw new AppError({
            status: 404,
            code: 'ASSIGNMENT_NOT_FOUND',
            title: 'Assignment not found',
          });
        }
        const reg = await RegistrationModel.findOne({
          userId: req.actor!.userId,
          workshopId: assignment.workshopId,
          status: 'confirmed',
        });
        if (!reg) {
          throw new AppError({
            status: 403,
            code: 'NOT_REGISTERED',
            title: 'Not registered for this workshop',
          });
        }
        const existingSubmission = await AssignmentSubmissionModel.findOne({
          assignmentId: assignment._id,
          userId: req.actor!.userId,
        })
          .select('score')
          .lean();
        if (existingSubmission && existingSubmission.score !== null) {
          throw new AppError({
            status: 409,
            code: 'ALREADY_GRADED',
            title: 'Assignment already graded',
            message: 'This submission has already been graded and cannot be overwritten.',
          });
        }
        const ticket = await storage.createSignedUpload({
          folder: `workshops/${assignment.workshopId.toString()}/assignments/${assignment._id.toString()}`,
          publicId: fileIn(
            `workshops/${assignment.workshopId.toString()}/assignments/${assignment._id.toString()}`,
            req.body?.fileName,
          ),
          resourceType: 'raw',
          maxBytes: 10 * 1024 * 1024,
        });
        res.json(ticket);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/assignments/:assignmentId/my-submission',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const assignmentId = assertValidObjectId(String(req.params.assignmentId), 'assignmentId');
        const assignment = await AssignmentModel.findOne({ _id: assignmentId, deletedAt: null });
        if (!assignment) {
          throw new AppError({
            status: 404,
            code: 'ASSIGNMENT_NOT_FOUND',
            title: 'Assignment not found',
          });
        }
        const reg = await RegistrationModel.findOne({
          userId: req.actor!.userId,
          workshopId: assignment.workshopId,
          status: 'confirmed',
        });
        if (!reg) {
          throw new AppError({
            status: 403,
            code: 'NOT_REGISTERED',
            title: 'Not registered for this workshop',
          });
        }
        const submission = await AssignmentSubmissionModel.findOne({
          assignmentId: assignment._id,
          userId: req.actor!.userId,
        });
        if (!submission) {
          res.json({ submission: null });
          return;
        }
        res.json({
          submission: {
            ...submission.toJSON(),
            downloadUrl: submission.filePublicId
              ? storage.getPublicUrl(submission.filePublicId, 'raw')
              : null,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/assignments/:assignmentId/submissions',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const assignmentId = assertValidObjectId(String(req.params.assignmentId), 'assignmentId');
        const assignment = await AssignmentModel.findOne({ _id: assignmentId, deletedAt: null });
        if (!assignment) {
          throw new AppError({
            status: 404,
            code: 'ASSIGNMENT_NOT_FOUND',
            title: 'Assignment not found',
          });
        }
        await assertOwner(assignment.workshopId.toString(), req.actor!);
        const items = await AssignmentSubmissionModel.find({ assignmentId })
          .populate('userId', 'name email')
          .sort({ submittedAt: -1 });
        res.json({
          items: items.map((s) => ({
            ...s.toJSON(),
            downloadUrl: s.filePublicId ? storage.getPublicUrl(s.filePublicId, 'raw') : null,
          })),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/assignments/:assignmentId/grade',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(GradeAssignmentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const assignmentId = assertValidObjectId(String(req.params.assignmentId), 'assignmentId');
        const userId = assertValidObjectId(req.body.userId, 'userId');
        const assignment = await AssignmentModel.findOne({ _id: assignmentId, deletedAt: null });
        if (!assignment) {
          throw new AppError({
            status: 404,
            code: 'ASSIGNMENT_NOT_FOUND',
            title: 'Assignment not found',
          });
        }
        await assertOwner(assignment.workshopId.toString(), req.actor!);
        if (req.body.score > assignment.maxScore) {
          throw new AppError({
            status: 400,
            code: 'SCORE_EXCEEDS_MAX',
            title: 'Score exceeds maximum score',
          });
        }
        const submission = await AssignmentSubmissionModel.findOneAndUpdate(
          { assignmentId, userId },
          {
            $set: {
              workshopId: assignment.workshopId,
              score: req.body.score,
              feedback: req.body.feedback,
              gradedBy: req.actor!.userId,
              gradedAt: new Date(),
            },
          },
          { returnDocument: 'after' },
        );
        if (!submission) {
          throw new AppError({
            status: 404,
            code: 'SUBMISSION_NOT_FOUND',
            title: 'Submission not found',
            message: 'No submission exists for this learner on this assignment.',
          });
        }
        res.json(submission);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
