import { z } from 'zod';
import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  extendZodWithOpenApi,
} from '@asteasolutions/zod-to-openapi';
import {
  AuthResponseSchema,
  AuthTokensSchema,
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  EmailChangeRequestSchema,
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
  ResetPasswordRequestSchema,
  SessionSummarySchema,
  UpdateProfileRequestSchema,
  UserPublicSchema,
  VerifyEmailConfirmSchema,
} from './auth.js';
import { HealthResponseSchema, ProblemDetailsSchema, ReadyResponseSchema } from './index.js';

extendZodWithOpenApi(z);

export interface OpenApiDocument {
  openapi: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: Array<{ url: string }>;
  paths?: Record<string, unknown>;
  [key: string]: unknown;
}

export function buildOpenApiDocument(): OpenApiDocument {
  const registry = new OpenAPIRegistry();

  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });

  registry.registerPath({
    method: 'get',
    path: '/healthz',
    summary: 'Liveness probe',
    tags: ['System'],
    responses: {
      200: {
        description: 'Service is alive',
        content: { 'application/json': { schema: HealthResponseSchema } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/readyz',
    summary: 'Readiness probe (MongoDB + KeyValue)',
    tags: ['System'],
    responses: {
      200: {
        description: 'Service is ready',
        content: { 'application/json': { schema: ReadyResponseSchema } },
      },
      503: {
        description: 'Service is not ready',
        content: { 'application/json': { schema: ReadyResponseSchema } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/register',
    summary: 'Register a new participant account (organizers require approval)',
    tags: ['Auth'],
    request: { body: { content: { 'application/json': { schema: RegisterRequestSchema } } } },
    responses: {
      201: {
        description: 'Registered',
        content: { 'application/json': { schema: AuthResponseSchema } },
      },
      409: {
        description: 'Email already exists',
        content: { 'application/problem+json': { schema: ProblemDetailsSchema } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/login',
    summary: 'Authenticate with email and password',
    tags: ['Auth'],
    request: { body: { content: { 'application/json': { schema: LoginRequestSchema } } } },
    responses: {
      200: {
        description: 'Authenticated',
        content: { 'application/json': { schema: AuthResponseSchema } },
      },
      401: {
        description: 'Invalid credentials',
        content: { 'application/problem+json': { schema: ProblemDetailsSchema } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/refresh',
    summary: 'Rotate refresh token and issue a new access JWT',
    tags: ['Auth'],
    request: { body: { content: { 'application/json': { schema: RefreshRequestSchema } } } },
    responses: {
      200: {
        description: 'Tokens rotated',
        content: { 'application/json': { schema: AuthTokensSchema } },
      },
      401: {
        description: 'Invalid or reused token',
        content: { 'application/problem+json': { schema: ProblemDetailsSchema } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/me',
    summary: 'Get authenticated user profile',
    tags: ['Auth'],
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: 'Current user',
        content: { 'application/json': { schema: UserPublicSchema } },
      },
    },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/auth/profile',
    summary: 'Update user profile',
    tags: ['Auth'],
    security: [{ bearerAuth: [] }],
    request: { body: { content: { 'application/json': { schema: UpdateProfileRequestSchema } } } },
    responses: {
      200: {
        description: 'Updated profile',
        content: { 'application/json': { schema: UserPublicSchema } },
      },
    },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/auth/password',
    summary: 'Change password and revoke other sessions',
    tags: ['Auth'],
    security: [{ bearerAuth: [] }],
    request: { body: { content: { 'application/json': { schema: ChangePasswordRequestSchema } } } },
    responses: {
      200: {
        description: 'Password changed',
        content: { 'application/json': { schema: AuthTokensSchema } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/forgot-password',
    summary: 'Request password reset email (always returns 200)',
    tags: ['Auth'],
    request: { body: { content: { 'application/json': { schema: ForgotPasswordRequestSchema } } } },
    responses: { 200: { description: 'Accepted' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/reset-password',
    summary: 'Reset password using single-use token',
    tags: ['Auth'],
    request: { body: { content: { 'application/json': { schema: ResetPasswordRequestSchema } } } },
    responses: { 200: { description: 'Password reset' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/verify-email/confirm',
    summary: 'Confirm email address using single-use token',
    tags: ['Auth'],
    request: { body: { content: { 'application/json': { schema: VerifyEmailConfirmSchema } } } },
    responses: { 200: { description: 'Email verified' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/email/change',
    summary: 'Request email address change',
    tags: ['Auth'],
    security: [{ bearerAuth: [] }],
    request: { body: { content: { 'application/json': { schema: EmailChangeRequestSchema } } } },
    responses: { 200: { description: 'Verification sent to new email' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/sessions',
    summary: 'List active sessions',
    tags: ['Auth'],
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: 'Active sessions',
        content: { 'application/json': { schema: z.array(SessionSummarySchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/auth/me',
    summary: 'Anonymise account (keeps issued certificates verifiable)',
    tags: ['Auth'],
    security: [{ bearerAuth: [] }],
    request: { body: { content: { 'application/json': { schema: DeleteAccountRequestSchema } } } },
    responses: { 200: { description: 'Account anonymised' } },
  });

  const generator = new OpenApiGeneratorV31(registry.definitions);
  return generator.generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Kalvi Vaayil v2 API',
      version: '0.2.0',
      description: 'Bilingual (English/Tamil) workshop & learning platform API.',
    },
    servers: [{ url: '/api/v1' }],
  }) as unknown as OpenApiDocument;
}
