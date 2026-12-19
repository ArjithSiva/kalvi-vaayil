import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { HttpUrlSchema } from './workshops.js';

extendZodWithOpenApi(z);

/** UTF-8 byte length without relying on TextEncoder/Buffer (works in browser and Node). */
function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const cp = char.codePointAt(0) ?? 0;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export const UserRoleSchema = z.enum(['admin', 'organizer', 'participant']).openapi('UserRole');
export const LanguageSchema = z.enum(['en', 'ta']).openapi('Language');
export const OrganizerStatusSchema = z
  .enum(['none', 'pending', 'approved', 'rejected'])
  .openapi('OrganizerStatus');

export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(32)
  .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/, 'Username must be lowercase letters, numbers, or hyphens')
  .openapi('Username');

export const PasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  // bcrypt silently ignores everything after 72 bytes (Tamil characters use 3 bytes each)
  .refine((value) => utf8ByteLength(value) <= 72, 'Password is too long');

export const RegisterRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    password: PasswordSchema,
    name: z.string().trim().min(2).max(60),
    language: LanguageSchema.default('en'),
    requestOrganizer: z.boolean().default(false),
  })
  .openapi('RegisterRequest');

export const LoginRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(1),
    deviceLabel: z.string().trim().max(80).optional(),
  })
  .openapi('LoginRequest');

export const RefreshRequestSchema = z
  .object({
    refreshToken: z.string().min(16),
  })
  .openapi('RefreshRequest');

export const ChangePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: PasswordSchema,
  })
  .openapi('ChangePasswordRequest');

export const UpdateProfileRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    phone: z.string().trim().max(24).optional(),
    bio: z.string().trim().max(500).optional(),
    portfolioPublic: z.boolean().optional(),
    degree: z.string().trim().max(120).optional(),
    qualifications: z.array(z.string().trim().max(80)).max(20).optional(),
    interests: z.array(z.string().trim().max(40)).max(20).optional(),
    socialLinks: z
      .object({
        linkedin: HttpUrlSchema.optional().or(z.literal('')),
        twitter: HttpUrlSchema.optional().or(z.literal('')),
        website: HttpUrlSchema.optional().or(z.literal('')),
      })
      .optional(),
    language: LanguageSchema.optional(),
    darkMode: z.boolean().optional(),
    username: UsernameSchema.optional(),
  })
  .openapi('UpdateProfileRequest');

export const ForgotPasswordRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
  })
  .openapi('ForgotPasswordRequest');

export const ResetPasswordRequestSchema = z
  .object({
    token: z.string().min(16),
    newPassword: PasswordSchema,
  })
  .openapi('ResetPasswordRequest');

export const VerifyEmailConfirmSchema = z
  .object({
    token: z.string().min(16),
  })
  .openapi('VerifyEmailConfirm');

export const EmailChangeRequestSchema = z
  .object({
    newEmail: z.string().trim().toLowerCase().email(),
    currentPassword: z.string().min(1),
  })
  .openapi('EmailChangeRequest');

export const DeleteAccountRequestSchema = z
  .object({
    currentPassword: z.string().min(1),
  })
  .openapi('DeleteAccountRequest');

export const UserPublicSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    email: z.string().email(),
    name: z.string(),
    username: z.string(),
    role: UserRoleSchema,
    organizerRequestStatus: OrganizerStatusSchema,
    emailVerified: z.boolean(),
    mustChangePassword: z.boolean(),
    phone: z.string(),
    bio: z.string(),
    portfolioPublic: z.boolean(),
    degree: z.string(),
    qualifications: z.array(z.string()),
    interests: z.array(z.string()),
    socialLinks: z.object({
      linkedin: z.string(),
      twitter: z.string(),
      website: z.string(),
    }),
    avatarUrl: z.string().nullable(),
    language: LanguageSchema,
    darkMode: z.boolean(),
    createdAt: z.string().datetime(),
  })
  .openapi('UserPublic');

export const AuthTokensSchema = z
  .object({
    accessToken: z.string(),
    refreshToken: z.string(),
    expiresInSeconds: z.number().int().positive(),
    sessionId: z.string(),
  })
  .openapi('AuthTokens');

export const AuthResponseSchema = z
  .object({
    user: UserPublicSchema,
    tokens: AuthTokensSchema,
  })
  .openapi('AuthResponse');

export const SessionSummarySchema = z
  .object({
    id: z.string(),
    deviceLabel: z.string(),
    ip: z.string(),
    createdAt: z.string().datetime(),
    lastUsedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    isCurrent: z.boolean(),
  })
  .openapi('SessionSummary');

export type UserRole = z.infer<typeof UserRoleSchema>;
export type Language = z.infer<typeof LanguageSchema>;
export type OrganizerStatus = z.infer<typeof OrganizerStatusSchema>;
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;
export type VerifyEmailConfirm = z.infer<typeof VerifyEmailConfirmSchema>;
export type EmailChangeRequest = z.infer<typeof EmailChangeRequestSchema>;
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;
export type UserPublic = z.infer<typeof UserPublicSchema>;
export type AuthTokens = z.infer<typeof AuthTokensSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
export type SessionSummary = z.infer<typeof SessionSummarySchema>;
