import { Router } from 'express';
import { getSigningSecret, type AppConfig } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { AttendanceModel } from '../attendance/schema.js';
import { CertificateModel, signVerificationId } from '../certificates/schema.js';
import { UserModel } from './schema.js';

export function createUsersRouter(config: AppConfig): Router {
  const router = Router();

  // Public participant portfolio — exposes only non-sensitive profile data & issued certificates
  router.get('/p/:username', async (req, res, next) => {
    try {
      const username = String(req.params.username).trim().toLowerCase();
      if (!username || username.length < 2 || username.length > 40) {
        throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'Profile not found' });
      }
      const user = await UserModel.findOne({
        username,
        deletedAt: null,
        portfolioPublic: true,
      })
        .select('name username bio degree qualifications interests socialLinks createdAt role')
        .lean();
      if (!user) {
        throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'Profile not found' });
      }

      const [certificates, attendedCount] = await Promise.all([
        CertificateModel.find({ userId: user._id, status: 'issued' })
          .sort({ issuedAt: -1 })
          .populate('workshopId', 'title mode durationDays')
          .lean(),
        AttendanceModel.countDocuments({ userId: user._id, status: 'present' }),
      ]);

      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({
        profile: {
          name: user.name,
          username: user.username,
          bio: user.bio,
          degree: user.degree,
          qualifications: user.qualifications,
          interests: user.interests,
          socialLinks: user.socialLinks,
          memberSince: user.createdAt,
        },
        stats: {
          certificatesCount: certificates.length,
          attendedSessionsCount: attendedCount,
        },
        certificates: certificates.map((c) => ({
          certificateNumber: c.certificateNumber,
          verificationId: c.verificationId,
          signature: signVerificationId(c.verificationId, getSigningSecret(config)),
          issuedAt: c.issuedAt,
          attendancePercent: c.attendancePercent,
          workshop: c.workshopId,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
