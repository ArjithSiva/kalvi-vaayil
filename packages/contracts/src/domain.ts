import { z } from 'zod';
import { HttpUrlSchema } from './workshops.js';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

export const MarkAttendanceSchema = z.object({
  marks: z
    .array(
      z.object({
        userId: z.string().min(1),
        status: z.enum(['present', 'absent']).default('present'),
      }),
    )
    .min(1),
});

export const ScanRotatingQrSchema = z.object({
  token: z.string().min(10),
});

export const CreateAnnouncementSchema = z.object({
  title: z.string().trim().min(2).max(160),
  content: z.string().trim().min(2).max(4000),
});

export const SubmitFeedbackSchema = z.object({
  workshopRating: z.coerce.number().int().min(1).max(5),
  organizerRating: z.coerce.number().int().min(1).max(5),
  workshopComment: z.string().trim().max(1000).default(''),
  organizerComment: z.string().trim().max(1000).default(''),
});

export const CreateAssignmentSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).default(''),
  dueDate: z.string().datetime().optional(),
  maxScore: z.coerce.number().min(1).max(1000).default(100),
});

// No defaults here: an edit must only change what was sent.
export const UpdateAssignmentSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(2000).optional(),
  dueDate: z.string().datetime().nullable().optional(),
  maxScore: z.coerce.number().min(1).max(1000).optional(),
});

export const SubmitAssignmentSchema = z.object({
  content: z.string().trim().max(10000).default(''),
  filePublicId: z.string().optional(),
  fileName: z.string().max(200).optional(),
});

export const GradeAssignmentSchema = z.object({
  userId: z.string().min(1),
  score: z.coerce.number().min(0).max(1000),
  feedback: z.string().trim().max(1000).default(''),
});

export const CreateResourceSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).default(''),
  type: z.enum(['pdf', 'doc', 'link']),
  externalUrl: HttpUrlSchema.optional().or(z.literal('')),
  filePublicId: z.string().optional(),
  targetAudience: z.enum(['online', 'physical', 'all']).default('all'),
});

export const ReviewOrganizerRequestSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  canHostPhysicalEvents: z.boolean().default(false),
});

export const UpdateAppSettingsSchema = z.object({
  minAttendancePercent: z.coerce.number().int().min(0).max(100).optional(),
  aiPrimaryProvider: z.enum(['groq', 'gemini']).optional(),
  aiSmartModels: z.record(z.string()).optional(),
  aiFastModels: z.record(z.string()).optional(),
  aiAllowList: z.array(z.string()).optional(),
  aiDailyRealLimit: z.coerce.number().int().min(1).max(5000).optional(),
  aiDailyDemoLimit: z.coerce.number().int().min(1).max(5000).optional(),
});

export const QuizQuestionSchema = z
  .object({
    question: z.string().trim().min(2),
    options: z.array(z.string().trim().min(1)).min(2).max(6),
    correctOption: z.number().int().min(0),
    explanation: z.string().default(''),
    points: z.number().min(1).default(1),
  })
  .refine((q) => q.correctOption < q.options.length, {
    message: 'correctOption must refer to an existing option',
    path: ['correctOption'],
  });

export const CreateQuizSchema = z.object({
  title: z.string().trim().min(2).max(160),
  passingScore: z.coerce.number().min(0).max(100).default(60),
  maxAttempts: z.coerce.number().int().min(1).max(10).default(3),
  questions: z.array(QuizQuestionSchema).min(1),
});

export type QuizQuestionInput = z.infer<typeof QuizQuestionSchema>;
export type CreateQuizInput = z.infer<typeof CreateQuizSchema>;
