import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type {
  AuthResponse,
  AuthTokens,
  ChangePasswordRequest,
  DeleteAccountRequest,
  EmailChangeRequest,
  LoginRequest,
  RegisterRequest,
  ResetPasswordRequest,
  SessionSummary,
  UpdateProfileRequest,
  UserPublic,
} from '@kalvi/contracts';
import type { AppConfig } from '../../config/env.js';
import type { Logger } from '../../lib/logger.js';
import { AppError } from '../../lib/errors.js';
import type { MailerPort } from '../../ports/mailer.js';
import type { StoragePort } from '../../ports/storage.js';
import { recordAudit } from '../audit/schema.js';
import { ensureDefaultOrg } from '../orgs/schema.js';
import { UserModel, VerificationTokenModel, type UserDoc } from '../users/schema.js';
import { SessionModel } from './sessions.js';

const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const USERNAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const BCRYPT_ROUNDS = 12;

const COMMON_PASSWORDS = new Set([
  'password',
  'password123',
  '12345678',
  '123456789',
  'qwerty123',
  'admin123',
  'letmein1',
]);

export interface AccessTokenPayload {
  sub: string;
  orgId: string;
  role: UserDoc['role'];
  sid: string;
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function randomOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'learner'}-${suffix}`;
}

function assertStrongPassword(password: string): void {
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    throw new AppError({
      status: 400,
      code: 'WEAK_PASSWORD',
      title: 'Weak password',
      message: 'Please choose a less common password.',
    });
  }
}

let dummyHashPromise: Promise<string> | null = null;
/** Hash compared against when the email is unknown, so response time does not reveal which emails exist. */
function getDummyHash(): Promise<string> {
  dummyHashPromise ??= bcrypt.hash('kalvi-timing-pad', BCRYPT_ROUNDS);
  return dummyHashPromise;
}

export class AuthService {
  constructor(
    private readonly config: AppConfig,
    private readonly mailer: MailerPort,
    private readonly storage: StoragePort,
    private readonly logger?: Logger,
  ) {}

  toPublicUser(user: UserDoc): UserPublic {
    return {
      id: user._id.toString(),
      orgId: user.orgId.toString(),
      email: user.email,
      name: user.name,
      username: user.username,
      role: user.role,
      organizerRequestStatus: user.organizerRequestStatus,
      emailVerified: user.emailVerified,
      mustChangePassword: user.mustChangePassword,
      phone: user.phone,
      bio: user.bio,
      portfolioPublic: user.portfolioPublic,
      degree: user.degree,
      qualifications: user.qualifications,
      interests: user.interests,
      socialLinks: {
        linkedin: user.socialLinks?.linkedin ?? '',
        twitter: user.socialLinks?.twitter ?? '',
        website: user.socialLinks?.website ?? '',
      },
      avatarUrl: user.avatarPublicId
        ? this.storage.getPublicUrl(user.avatarPublicId, 'image')
        : null,
      language: user.language,
      darkMode: user.darkMode,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private signAccessToken(user: UserDoc, sessionId: string): string {
    const payload: AccessTokenPayload = {
      sub: user._id.toString(),
      orgId: user.orgId.toString(),
      role: user.role,
      sid: sessionId,
    };
    return jwt.sign(payload, this.config.JWT_ACCESS_SECRET, {
      expiresIn: ACCESS_TTL_SECONDS,
    });
  }

  verifyAccessToken(token: string): AccessTokenPayload {
    try {
      return jwt.verify(token, this.config.JWT_ACCESS_SECRET) as AccessTokenPayload;
    } catch {
      throw new AppError({
        status: 401,
        code: 'INVALID_TOKEN',
        title: 'Unauthorized',
        message: 'Invalid or expired access token.',
      });
    }
  }

  private async issueSession(
    user: UserDoc,
    ip: string,
    deviceLabel = 'Unknown device',
  ): Promise<AuthTokens> {
    const rawRefresh = randomOpaqueToken();
    const session = await SessionModel.create({
      userId: user._id,
      orgId: user.orgId,
      familyId: crypto.randomUUID(),
      refreshTokenHash: sha256(rawRefresh),
      previousRefreshTokenHashes: [],
      deviceLabel,
      ip,
      lastUsedAt: new Date(),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });

    const accessToken = this.signAccessToken(user, session._id.toString());
    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresInSeconds: ACCESS_TTL_SECONDS,
      sessionId: session._id.toString(),
    };
  }

  async bootstrapFirstAdmin(): Promise<boolean> {
    const email = this.config.ADMIN_EMAIL;
    const password = this.config.ADMIN_PASSWORD;
    if (!email || !password) return false;

    const existing = await UserModel.findOne({ email: email.toLowerCase() });
    if (existing) return false;

    const org = await ensureDefaultOrg();
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await UserModel.create({
      orgId: org._id,
      email: email.toLowerCase(),
      passwordHash,
      name: 'System Admin',
      username: slugifyName('admin'),
      role: 'admin',
      emailVerified: true,
      mustChangePassword: true,
    });
    return true;
  }

  async register(input: RegisterRequest, ip: string): Promise<AuthResponse> {
    assertStrongPassword(input.password);
    const existing = await UserModel.findOne({ email: input.email.toLowerCase() });
    if (existing) {
      throw new AppError({
        status: 409,
        code: 'EMAIL_EXISTS',
        title: 'Email already registered',
        message: 'An account with this email already exists.',
      });
    }

    const org = await ensureDefaultOrg();
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const user = await UserModel.create({
      orgId: org._id,
      email: input.email.toLowerCase(),
      passwordHash,
      name: input.name,
      username: slugifyName(input.name),
      role: 'participant',
      organizerRequestStatus: input.requestOrganizer ? 'pending' : 'none',
      language: input.language,
    });

    const tokens = await this.issueSession(user, ip);
    await this.sendVerificationEmail(user).catch(() => undefined);

    return { user: this.toPublicUser(user), tokens };
  }

  async login(input: LoginRequest, ip: string): Promise<AuthResponse> {
    const user = await UserModel.findOne({
      email: input.email.toLowerCase(),
      deletedAt: null,
    });
    if (!user) {
      await bcrypt.compare(input.password, await getDummyHash());
      throw new AppError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        title: 'Invalid credentials',
        message: 'Invalid email or password.',
      });
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new AppError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        title: 'Invalid credentials',
        message: 'Invalid email or password.',
      });
    }

    const tokens = await this.issueSession(user, ip, input.deviceLabel ?? 'Web browser');
    return { user: this.toPublicUser(user), tokens };
  }

  async refresh(rawRefreshToken: string, ip: string): Promise<AuthTokens> {
    const hash = sha256(rawRefreshToken);
    const nextRefresh = randomOpaqueToken();
    const now = new Date();

    // Atomic rotation: when two requests present the same token at once, only one can match.
    const session = await SessionModel.findOneAndUpdate(
      { refreshTokenHash: hash, revokedAt: null, expiresAt: { $gt: now } },
      {
        $set: {
          refreshTokenHash: sha256(nextRefresh),
          ip,
          lastUsedAt: now,
          expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
        },
        $push: { previousRefreshTokenHashes: { $each: [hash], $slice: -10 } },
      },
      { returnDocument: 'after' },
    );

    if (!session) {
      // A previously rotated token was presented again: treat the whole family as stolen.
      const reused = await SessionModel.findOne({ previousRefreshTokenHashes: hash });
      if (reused) {
        await SessionModel.updateMany(
          { familyId: reused.familyId, revokedAt: null },
          { $set: { revokedAt: new Date(), revokeReason: 'refresh_token_reuse' } },
        );
        throw new AppError({
          status: 401,
          code: 'TOKEN_REUSE_DETECTED',
          title: 'Session revoked',
          message: 'Refresh token reuse detected. Please sign in again.',
        });
      }
      throw new AppError({
        status: 401,
        code: 'INVALID_REFRESH_TOKEN',
        title: 'Unauthorized',
        message: 'Invalid or expired refresh token.',
      });
    }

    const user = await UserModel.findOne({ _id: session.userId, deletedAt: null });
    if (!user) {
      throw new AppError({ status: 401, code: 'USER_NOT_FOUND', title: 'Unauthorized' });
    }

    return {
      accessToken: this.signAccessToken(user, session._id.toString()),
      refreshToken: nextRefresh,
      expiresInSeconds: ACCESS_TTL_SECONDS,
      sessionId: session._id.toString(),
    };
  }

  async logout(sessionId: string): Promise<void> {
    await SessionModel.findByIdAndUpdate(sessionId, {
      $set: { revokedAt: new Date(), revokeReason: 'logout' },
    });
  }

  async logoutAll(userId: string): Promise<void> {
    await SessionModel.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokeReason: 'logout_all' } },
    );
  }

  async listSessions(userId: string, currentSessionId: string): Promise<SessionSummary[]> {
    const sessions = await SessionModel.find({
      userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }).sort({ lastUsedAt: -1 });

    return sessions.map((s) => ({
      id: s._id.toString(),
      deviceLabel: s.deviceLabel,
      ip: s.ip,
      createdAt: s.createdAt.toISOString(),
      lastUsedAt: s.lastUsedAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      isCurrent: s._id.toString() === currentSessionId,
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const updated = await SessionModel.findOneAndUpdate(
      { _id: sessionId, userId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokeReason: 'user_revoked' } },
    );
    if (!updated) {
      throw new AppError({ status: 404, code: 'SESSION_NOT_FOUND', title: 'Session not found' });
    }
  }

  async getMe(userId: string): Promise<UserPublic> {
    const user = await UserModel.findOne({ _id: userId, deletedAt: null });
    if (!user) throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });
    return this.toPublicUser(user);
  }

  async updateProfile(userId: string, input: UpdateProfileRequest): Promise<UserPublic> {
    const user = await UserModel.findOne({ _id: userId, deletedAt: null });
    if (!user) throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });

    if (input.username && input.username !== user.username) {
      if (
        user.usernameUpdatedAt &&
        Date.now() - user.usernameUpdatedAt.getTime() < USERNAME_COOLDOWN_MS
      ) {
        throw new AppError({
          status: 429,
          code: 'USERNAME_COOLDOWN',
          title: 'Username recently changed',
          message: 'Username can only be changed once every 30 days.',
        });
      }
      const conflict = await UserModel.findOne({ username: input.username });
      if (conflict) {
        throw new AppError({
          status: 409,
          code: 'USERNAME_TAKEN',
          title: 'Username already taken',
        });
      }
      user.username = input.username;
      user.usernameUpdatedAt = new Date();
    }

    if (input.name !== undefined) user.name = input.name;
    if (input.phone !== undefined) user.phone = input.phone;
    if (input.bio !== undefined) user.bio = input.bio;
    if (input.portfolioPublic !== undefined) user.portfolioPublic = input.portfolioPublic;
    if (input.degree !== undefined) user.degree = input.degree;
    if (input.qualifications !== undefined) user.qualifications = input.qualifications;
    if (input.interests !== undefined) user.interests = input.interests;
    if (input.language !== undefined) user.language = input.language;
    if (input.darkMode !== undefined) user.darkMode = input.darkMode;
    if (input.socialLinks) {
      user.socialLinks = {
        linkedin: input.socialLinks.linkedin ?? user.socialLinks.linkedin,
        twitter: input.socialLinks.twitter ?? user.socialLinks.twitter,
        website: input.socialLinks.website ?? user.socialLinks.website,
      };
    }

    await user.save();
    return this.toPublicUser(user);
  }

  async changePassword(
    userId: string,
    input: ChangePasswordRequest,
    ip: string,
  ): Promise<AuthTokens> {
    assertStrongPassword(input.newPassword);
    const user = await UserModel.findOne({ _id: userId, deletedAt: null });
    if (!user) throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });

    const valid = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!valid) {
      throw new AppError({
        status: 401,
        code: 'INVALID_PASSWORD',
        title: 'Invalid password',
        message: 'Current password is incorrect.',
      });
    }

    user.passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
    user.mustChangePassword = false;
    await user.save();

    await this.logoutAll(userId);
    await recordAudit({
      orgId: user.orgId,
      actorId: user._id,
      action: 'auth.password_changed',
      targetType: 'user',
      targetId: user._id.toString(),
      ip,
      metadata: {},
    });
    return this.issueSession(user, ip);
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await UserModel.findOne({ email: email.toLowerCase(), deletedAt: null });
    if (!user) return; // Never enumerate users

    const rawToken = randomOpaqueToken();
    await VerificationTokenModel.create({
      userId: user._id,
      purpose: 'password_reset',
      tokenHash: sha256(rawToken),
      expiresAt: new Date(Date.now() + RESET_TTL_MS),
    });

    const resetUrl = `${this.config.VERIFY_BASE_URL}/reset-password?token=${rawToken}`;
    const subject =
      user.language === 'ta'
        ? 'கல்வி வாயில் — கடவுச்சொல் மீட்டமைப்பு'
        : 'Kalvi Vaayil — Reset your password';
    const text =
      user.language === 'ta'
        ? `உங்கள் கடவுச்சொல்லை மீட்டமைக்க இந்த இணைப்பைப் பயன்படுத்தவும் (30 நிமிடங்கள் செல்லுபடியாகும்): ${resetUrl}`
        : `Reset your password using this link (expires in 30 minutes): ${resetUrl}`;
    try {
      await this.mailer.send({ to: user.email, subject, text, locale: user.language });
    } catch (err) {
      // Never reveal (via a 500) that this email belongs to an account.
      this.logger?.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Failed to send password reset email',
      );
    }
  }

  async resetPassword(input: ResetPasswordRequest): Promise<void> {
    assertStrongPassword(input.newPassword);
    const tokenDoc = await VerificationTokenModel.findOneAndUpdate(
      {
        tokenHash: sha256(input.token),
        purpose: 'password_reset',
        usedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { usedAt: new Date() } },
    );
    if (!tokenDoc) {
      throw new AppError({
        status: 400,
        code: 'INVALID_RESET_TOKEN',
        title: 'Invalid or expired token',
      });
    }

    const user = await UserModel.findOne({ _id: tokenDoc.userId, deletedAt: null });
    if (!user) throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });

    user.passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
    user.mustChangePassword = false;
    await user.save();
    await this.logoutAll(user._id.toString());
  }

  async sendVerificationEmail(user: UserDoc): Promise<void> {
    if (user.emailVerified) return;
    const rawToken = randomOpaqueToken();
    await VerificationTokenModel.create({
      userId: user._id,
      purpose: 'email_verify',
      tokenHash: sha256(rawToken),
      expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
    });

    const verifyUrl = `${this.config.VERIFY_BASE_URL}/verify-email?token=${rawToken}`;
    const subject =
      user.language === 'ta'
        ? 'கல்வி வாயில் — மின்னஞ்சலை உறுதிப்படுத்தவும்'
        : 'Kalvi Vaayil — Verify your email';
    const text =
      user.language === 'ta'
        ? `உங்கள் மின்னஞ்சலை உறுதிப்படுத்த இந்த இணைப்பைக் கிளிக் செய்க: ${verifyUrl}`
        : `Verify your email using this link: ${verifyUrl}`;
    await this.mailer.send({ to: user.email, subject, text, locale: user.language });
  }

  async confirmEmail(token: string): Promise<void> {
    const tokenDoc = await VerificationTokenModel.findOneAndUpdate(
      {
        tokenHash: sha256(token),
        purpose: { $in: ['email_verify', 'email_change'] },
        usedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { usedAt: new Date() } },
    );
    if (!tokenDoc) {
      throw new AppError({
        status: 400,
        code: 'INVALID_VERIFY_TOKEN',
        title: 'Invalid or expired token',
      });
    }

    const update: Record<string, unknown> = { emailVerified: true };
    if (tokenDoc.purpose === 'email_change' && tokenDoc.targetEmail) {
      const taken = await UserModel.exists({
        email: tokenDoc.targetEmail,
        _id: { $ne: tokenDoc.userId },
      });
      if (taken) {
        throw new AppError({ status: 409, code: 'EMAIL_EXISTS', title: 'Email already in use' });
      }
      update.email = tokenDoc.targetEmail;
    }
    await UserModel.findByIdAndUpdate(tokenDoc.userId, { $set: update });
  }

  async requestEmailChange(userId: string, input: EmailChangeRequest): Promise<void> {
    const user = await UserModel.findOne({ _id: userId, deletedAt: null });
    if (!user) throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });

    const valid = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!valid) {
      throw new AppError({ status: 401, code: 'INVALID_PASSWORD', title: 'Invalid password' });
    }

    const taken = await UserModel.findOne({ email: input.newEmail.toLowerCase() });
    if (taken) {
      throw new AppError({ status: 409, code: 'EMAIL_EXISTS', title: 'Email already in use' });
    }

    const rawToken = randomOpaqueToken();
    await VerificationTokenModel.create({
      userId: user._id,
      purpose: 'email_change',
      tokenHash: sha256(rawToken),
      targetEmail: input.newEmail.toLowerCase(),
      expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
    });

    const verifyUrl = `${this.config.VERIFY_BASE_URL}/verify-email?token=${rawToken}`;
    const subject =
      user.language === 'ta'
        ? 'கல்வி வாயில் — புதிய மின்னஞ்சலை உறுதிப்படுத்தவும்'
        : 'Kalvi Vaayil — Confirm email change';
    const text =
      user.language === 'ta'
        ? `உங்கள் புதிய மின்னஞ்சல் முகவரியை உறுதிப்படுத்தவும்: ${verifyUrl}`
        : `Confirm your new email address: ${verifyUrl}`;
    await this.mailer.send({
      to: input.newEmail,
      subject,
      text,
      locale: user.language,
    });
  }

  async resendVerificationEmail(userId: string): Promise<void> {
    const user = await UserModel.findOne({ _id: userId, deletedAt: null });
    if (!user) throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });
    await this.sendVerificationEmail(user);
  }

  async createAvatarUploadTicket(userId: string) {
    return this.storage.createSignedUpload({
      folder: 'avatars',
      publicId: `avatars/${userId}-${Date.now()}`,
      resourceType: 'image',
      maxBytes: 2 * 1024 * 1024,
    });
  }

  async setAvatar(userId: string, publicId: string) {
    // Only a file uploaded through this user's own ticket can become their photo.
    if (!publicId.startsWith(`avatars/${userId}-`)) {
      throw new AppError({ status: 400, code: 'INVALID_AVATAR', title: 'Invalid photo' });
    }
    await UserModel.updateOne({ _id: userId, deletedAt: null }, { avatarPublicId: publicId });
    return this.getMe(userId);
  }

  async exportMyData(userId: string) {
    const user = await UserModel.findOne({ _id: userId, deletedAt: null });
    if (!user) throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });
    const sessions = await this.listSessions(userId, '');
    return {
      exportedAt: new Date().toISOString(),
      profile: this.toPublicUser(user),
      sessions,
    };
  }

  async deleteAccount(userId: string, input: DeleteAccountRequest, ip: string): Promise<void> {
    const user = await UserModel.findOne({ _id: userId, deletedAt: null });
    if (!user) throw new AppError({ status: 404, code: 'USER_NOT_FOUND', title: 'User not found' });

    const valid = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!valid) {
      throw new AppError({ status: 401, code: 'INVALID_PASSWORD', title: 'Invalid password' });
    }

    const now = new Date();
    // Anonymise user so issued certificates remain verifiable (Q8 default).
    user.name = 'Deleted user';
    user.email = `deleted-${user._id.toString()}@anonymised.invalid`;
    user.username = `deleted-${user._id.toString().slice(-8)}`;
    user.phone = '';
    user.bio = '';
    user.portfolioPublic = false;
    user.degree = '';
    user.qualifications = [];
    user.interests = [];
    user.socialLinks = { linkedin: '', twitter: '', website: '' };
    user.avatarPublicId = null;
    user.deletedAt = now;
    user.anonymisedAt = now;
    await user.save();

    await this.logoutAll(userId);
    await recordAudit({
      orgId: user.orgId,
      actorId: user._id,
      action: 'auth.account_anonymised',
      targetType: 'user',
      targetId: user._id.toString(),
      ip,
      metadata: {},
    });
  }
}
