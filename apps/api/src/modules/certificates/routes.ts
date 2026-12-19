import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Router } from 'express';
import { CreateQuizSchema } from '@kalvi/contracts';
import { z } from 'zod';
import { createRateLimiter } from '../../common/rateLimit.js';
import { validateBody } from '../../common/validate.js';
import { getSigningSecret, type AppConfig } from '../../config/env.js';
import { AppError, assertValidObjectId } from '../../lib/errors.js';
import { enqueueOutboxEvent } from '../../platform/outbox.js';
import type { KeyValuePort } from '../../ports/keyValue.js';
import { AppSettingsModel } from '../admin/schema.js';
import { AttendanceModel } from '../attendance/schema.js';
import { createRequireAuth, requirePolicy, type AuthenticatedRequest } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { UserModel } from '../users/schema.js';
import { SessionModel, WorkshopModel } from '../workshops/schema.js';
import {
  CertificateEventModel,
  CertificateModel,
  QuizAttemptModel,
  QuizModel,
  nextCertificateNumber,
  signVerificationId,
  verifySignature,
} from './schema.js';
import { isConfirmedParticipant, requireWorkshopAccess } from '../registrations/access.js';
import { renderCertificatePdf } from './pdf.js';

const SubmitQuizSchema = z.object({
  answers: z.array(z.number().int().min(0)).max(100),
});

const RevokeSchema = z.object({
  reason: z.string().trim().min(3).max(400),
});

export function createCertificatesRouter(
  authService: AuthService,
  config: AppConfig,
  keyValue?: KeyValuePort,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const verifyLimiter = keyValue
    ? createRateLimiter(keyValue, {
        keyPrefix: 'cert-verify',
        maxRequests: 60,
        windowSeconds: 60,
      })
    : undefined;

  // List my issued certificates
  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const certs = await CertificateModel.find({ userId: req.actor!.userId })
        .sort({ issuedAt: -1 })
        .populate('workshopId', 'title mode durationDays');
      res.json({
        items: certs.map((c) => ({
          ...c.toJSON(),
          signature: signVerificationId(c.verificationId, getSigningSecret(config)),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Learner (or the workshop's organizer / an admin) downloads the certificate as a PDF, rendered on demand
  router.get('/:certificateId/pdf', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const certificateId = assertValidObjectId(String(req.params.certificateId), 'certificateId');
      const cert = await CertificateModel.findById(certificateId);
      if (!cert) {
        throw new AppError({
          status: 404,
          code: 'CERTIFICATE_NOT_FOUND',
          title: 'Certificate not found',
        });
      }
      const actor = req.actor!;
      let allowed = cert.userId.toString() === actor.userId || actor.role === 'admin';
      if (!allowed) {
        const workshop = await WorkshopModel.findById(cert.workshopId).select('organizerId');
        allowed = workshop?.organizerId.toString() === actor.userId;
      }
      if (!allowed) {
        throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Forbidden' });
      }

      const [user, workshop] = await Promise.all([
        UserModel.findById(cert.userId).select('name'),
        WorkshopModel.findById(cert.workshopId).select('title'),
      ]);
      const sig = signVerificationId(cert.verificationId, getSigningSecret(config));
      const verifyUrl = `${config.VERIFY_BASE_URL}/verify/${encodeURIComponent(cert.verificationId)}?s=${encodeURIComponent(sig)}`;
      const bytes = await renderCertificatePdf({
        recipientName: user?.name ?? 'Learner',
        workshopTitle: workshop?.title ?? 'Workshop',
        certificateNumber: cert.certificateNumber,
        issuedAt: cert.issuedAt,
        attendancePercent: cert.attendancePercent,
        quizScore: cert.quizScore,
        verifyUrl,
        revoked: cert.status === 'revoked',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${cert.certificateNumber}.pdf"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.end(Buffer.from(bytes));
    } catch (err) {
      next(err);
    }
  });

  // Organizer creates/updates quiz (enforces ownership)
  router.put(
    '/workshops/:workshopId/quiz',
    requireAuth,
    requirePolicy('workshop:manage'),
    validateBody(CreateQuizSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null });
        if (!workshop)
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        if (req.actor!.role !== 'admin' && workshop.organizerId.toString() !== req.actor!.userId) {
          throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Not your workshop' });
        }
        const quiz = await QuizModel.findOneAndUpdate(
          { workshopId: workshop._id },
          { $set: { ...req.body, orgId: workshop.orgId, workshopId: workshop._id } },
          { upsert: true, returnDocument: 'after' },
        );
        res.json(quiz);
      } catch (err) {
        next(err);
      }
    },
  );

  // Organizer fetches full quiz (including correctOption & explanation) for editing.
  // Returns { quiz: null } when none exists yet so the builder initializes cleanly without a 404.
  router.get(
    '/workshops/:workshopId/quiz/manage',
    requireAuth,
    requirePolicy('workshop:manage'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null });
        if (!workshop)
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        if (req.actor!.role !== 'admin' && workshop.organizerId.toString() !== req.actor!.userId) {
          throw new AppError({ status: 403, code: 'FORBIDDEN', title: 'Not your workshop' });
        }
        const quiz = await QuizModel.findOne({ workshopId: workshop._id });
        if (!quiz) {
          res.json({ quiz: null });
          return;
        }
        res.json({
          quiz: {
            id: quiz._id.toString(),
            title: quiz.title,
            passingScore: quiz.passingScore,
            maxAttempts: quiz.maxAttempts,
            questions: quiz.questions.map((q) => ({
              question: q.question,
              options: q.options,
              correctOption: q.correctOption,
              explanation: q.explanation ?? '',
              points: q.points,
            })),
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Participant fetches quiz WITHOUT correctOption
  router.get(
    '/workshops/:workshopId/quiz',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        await requireWorkshopAccess(workshopId, req.actor!);
        const quiz = await QuizModel.findOne({ workshopId });
        if (!quiz)
          throw new AppError({ status: 404, code: 'QUIZ_NOT_FOUND', title: 'Quiz not found' });
        res.json({
          id: quiz._id.toString(),
          title: quiz.title,
          passingScore: quiz.passingScore,
          maxAttempts: quiz.maxAttempts,
          questions: quiz.questions.map((q) => ({
            question: q.question,
            options: q.options,
            points: q.points,
          })),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Server-graded quiz submission
  router.post(
    '/workshops/:workshopId/quiz/submit',
    requireAuth,
    validateBody(SubmitQuizSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        await requireWorkshopAccess(workshopId, req.actor!);
        const quiz = await QuizModel.findOne({ workshopId });
        if (!quiz)
          throw new AppError({ status: 404, code: 'QUIZ_NOT_FOUND', title: 'Quiz not found' });

        const attempts = await QuizAttemptModel.countDocuments({
          quizId: quiz._id,
          userId: req.actor!.userId,
        });
        if (attempts >= quiz.maxAttempts) {
          throw new AppError({
            status: 429,
            code: 'MAX_ATTEMPTS',
            title: 'Maximum quiz attempts reached',
          });
        }

        let earned = 0;
        let total = 0;
        quiz.questions.forEach((q, idx) => {
          total += q.points;
          if (req.body.answers[idx] === q.correctOption) earned += q.points;
        });
        const scorePercent = total > 0 ? Math.round((earned / total) * 100) : 0;
        const passed = scorePercent >= quiz.passingScore;

        const attempt = await QuizAttemptModel.create({
          quizId: quiz._id,
          workshopId: quiz.workshopId,
          userId: req.actor!.userId,
          answers: req.body.answers,
          scorePercent,
          passed,
        });
        res.status(201).json({
          scorePercent,
          passed,
          attemptId: attempt._id.toString(),
          attemptsRemaining: Math.max(0, quiz.maxAttempts - (attempts + 1)),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Single idempotent eligibility + auto-issue engine
  router.post(
    '/workshops/:workshopId/evaluate',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const workshopId = assertValidObjectId(String(req.params.workshopId), 'workshopId');
        const userId = req.actor!.userId;

        const existing = await CertificateModel.findOne({ workshopId, userId });
        if (existing) {
          const sig = signVerificationId(existing.verificationId, getSigningSecret(config));
          res.json({
            eligible: true,
            status: existing.status,
            certificate: existing,
            signature: sig,
          });
          return;
        }

        const [workshop, registered, settings, totalSessions, presentSessions, quiz] =
          await Promise.all([
            WorkshopModel.findOne({ _id: workshopId, deletedAt: null }).lean(),
            isConfirmedParticipant(userId, workshopId),
            AppSettingsModel.findById('global').lean(),
            SessionModel.countDocuments({ workshopId, deletedAt: null }),
            AttendanceModel.countDocuments({ workshopId, userId, status: 'present' }),
            QuizModel.findOne({ workshopId }).lean(),
          ]);
        if (!workshop)
          throw new AppError({
            status: 404,
            code: 'WORKSHOP_NOT_FOUND',
            title: 'Workshop not found',
          });
        if (!registered)
          throw new AppError({
            status: 403,
            code: 'NOT_REGISTERED',
            title: 'Not registered for this workshop',
          });

        const attendancePercent =
          totalSessions > 0 ? Math.round((presentSessions / totalSessions) * 100) : 0;
        const minPercent = settings?.minAttendancePercent ?? 80;

        let quizPassed = true;
        let bestQuizScore: number | null = null;
        if (quiz) {
          const best = await QuizAttemptModel.findOne({ quizId: quiz._id, userId }).sort({
            scorePercent: -1,
          });
          bestQuizScore = best?.scorePercent ?? null;
          quizPassed = Boolean(best?.passed);
        }

        if (attendancePercent < minPercent || !quizPassed) {
          res.json({
            eligible: false,
            attendancePercent,
            minPercent,
            quizRequired: Boolean(quiz),
            quizPassed,
            quizScore: bestQuizScore,
          });
          return;
        }

        const certificateNumber = await nextCertificateNumber(workshop.orgId.toString());
        const verificationId = crypto.randomBytes(12).toString('base64url');
        let certificate;
        try {
          certificate = await CertificateModel.create({
            orgId: workshop.orgId,
            workshopId: workshop._id,
            userId,
            certificateNumber,
            verificationId,
            status: 'issued',
            attendancePercent,
            quizScore: bestQuizScore,
            issuedAt: new Date(),
          });
        } catch (err) {
          // A concurrent evaluate call already issued it: return that certificate instead of failing.
          if ((err as { code?: number }).code === 11000) {
            const issued = await CertificateModel.findOne({ workshopId: workshop._id, userId });
            if (issued) {
              res.json({
                eligible: true,
                status: issued.status,
                certificate: issued,
                signature: signVerificationId(issued.verificationId, getSigningSecret(config)),
              });
              return;
            }
          }
          throw err;
        }

        await CertificateEventModel.create({
          certificateId: certificate._id,
          action: 'issued',
          actorId: new mongoose.Types.ObjectId(userId),
          note: 'Auto-issued on eligibility',
        });
        await enqueueOutboxEvent('certificate.render', {
          certificateId: certificate._id.toString(),
          certificateNumber,
        });

        const sig = signVerificationId(verificationId, getSigningSecret(config));
        res.status(201).json({ eligible: true, status: 'issued', certificate, signature: sig });
      } catch (err) {
        next(err);
      }
    },
  );

  // Revoke certificate (enforces ownership)
  router.post(
    '/:certificateId/revoke',
    requireAuth,
    requirePolicy('certificate:revoke'),
    validateBody(RevokeSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const certificateId = assertValidObjectId(
          String(req.params.certificateId),
          'certificateId',
        );
        const cert = await CertificateModel.findById(certificateId);
        if (!cert)
          throw new AppError({
            status: 404,
            code: 'CERT_NOT_FOUND',
            title: 'Certificate not found',
          });

        if (req.actor!.role !== 'admin') {
          const workshop = await WorkshopModel.findById(cert.workshopId).select('organizerId');
          if (!workshop || workshop.organizerId.toString() !== req.actor!.userId) {
            throw new AppError({
              status: 403,
              code: 'FORBIDDEN',
              title: 'Not your workshop certificate',
            });
          }
        }

        cert.status = 'revoked';
        cert.revokedAt = new Date();
        cert.revokeReason = req.body.reason;
        await cert.save();

        await CertificateEventModel.create({
          certificateId: cert._id,
          action: 'revoked',
          actorId: new mongoose.Types.ObjectId(req.actor!.userId),
          note: req.body.reason,
        });
        res.json(cert);
      } catch (err) {
        next(err);
      }
    },
  );

  // Public HMAC-signed Verify API
  const verifyMiddlewares = verifyLimiter ? [verifyLimiter] : [];
  router.get('/verify/:verificationId', ...verifyMiddlewares, async (req, res, next) => {
    try {
      const verificationId = String(req.params.verificationId);
      const sig = typeof req.query.s === 'string' ? req.query.s : '';
      if (!sig || !verifySignature(verificationId, sig, getSigningSecret(config))) {
        res.status(404).json({ status: 'not_found' });
        return;
      }
      const cert = await CertificateModel.findOne({ verificationId });
      if (!cert) {
        res.status(404).json({ status: 'not_found' });
        return;
      }
      const [user, workshop] = await Promise.all([
        UserModel.findById(cert.userId).select('name'),
        WorkshopModel.findById(cert.workshopId).select('title'),
      ]);

      res.setHeader('Cache-Control', 'public, max-age=60');
      if (cert.status === 'revoked') {
        res.json({
          status: 'revoked',
          certificateNumber: cert.certificateNumber,
          revokedAt: cert.revokedAt,
          revokeReason: cert.revokeReason,
        });
        return;
      }
      res.json({
        status: 'valid',
        certificateNumber: cert.certificateNumber,
        participantName: user?.name ?? 'Participant',
        workshopTitle: workshop?.title ?? 'Workshop',
        issuedAt: cert.issuedAt,
        attendancePercent: cert.attendancePercent,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
