import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

export const WorkshopModeSchema = z.enum(['online', 'physical', 'hybrid']).openapi('WorkshopMode');
export const WorkshopStatusSchema = z
  .enum(['draft', 'published', 'completed', 'cancelled'])
  .openapi('WorkshopStatus');
export const RegistrationModeSchema = z
  .enum(['online', 'physical', 'both'])
  .openapi('RegistrationMode');
export const AttendanceModeSchema = z.enum(['manual', 'qr', 'csv']).openapi('AttendanceMode');
export const LiveModeSchema = z.enum(['external_link', 'livekit']).openapi('LiveMode');

/** Only http(s) links are accepted so stored URLs can never be `javascript:` or `data:` payloads. */
export const HttpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Only http(s) links are allowed');

const WorkshopBaseSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(2000).default(''),
  topics: z.array(z.string().trim().max(40)).max(20).default([]),
  mode: WorkshopModeSchema.default('online'),
  venue: z.string().trim().max(240).default(''),
  capacity: z.coerce.number().int().min(1).max(5000),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  durationDays: z.coerce.number().int().min(1).max(60).default(1),
  totalClassesCount: z.coerce.number().int().min(1).max(200).default(1),
  liveMode: LiveModeSchema.default('external_link'),
  attendanceThresholdPct: z.coerce.number().int().min(10).max(100).default(70),
  liveScheduledMinutes: z.coerce.number().int().min(5).max(720).optional(),
});

const endNotBeforeStart = (v: { startDate?: string; endDate?: string }) =>
  !v.startDate || !v.endDate || new Date(v.endDate).getTime() >= new Date(v.startDate).getTime();

export const CreateWorkshopSchema = WorkshopBaseSchema.refine(endNotBeforeStart, {
  message: 'endDate must not be before startDate',
  path: ['endDate'],
}).openapi('CreateWorkshop');

export const UpdateWorkshopSchema = WorkshopBaseSchema.partial()
  .extend({
    status: WorkshopStatusSchema.optional(),
  })
  .refine(endNotBeforeStart, {
    message: 'endDate must not be before startDate',
    path: ['endDate'],
  })
  .openapi('UpdateWorkshop');

export const CreateSessionSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(1000).default(''),
    date: z.string().datetime(),
    startTime: z.string().datetime(),
    endTime: z.string().datetime(),
    meetingLink: HttpUrlSchema.optional().or(z.literal('')),
    attendanceMode: AttendanceModeSchema.default('manual'),
  })
  .refine((v) => new Date(v.endTime).getTime() > new Date(v.startTime).getTime(), {
    message: 'endTime must be after startTime',
    path: ['endTime'],
  })
  .openapi('CreateSession');

export const RegisterWorkshopSchema = z
  .object({
    mode: RegistrationModeSchema.default('online'),
  })
  .openapi('RegisterWorkshop');

export type WorkshopMode = z.infer<typeof WorkshopModeSchema>;
export type WorkshopStatus = z.infer<typeof WorkshopStatusSchema>;
export type RegistrationMode = z.infer<typeof RegistrationModeSchema>;
export type LiveMode = z.infer<typeof LiveModeSchema>;
export type CreateWorkshopInput = z.infer<typeof CreateWorkshopSchema>;
export type UpdateWorkshopInput = z.infer<typeof UpdateWorkshopSchema>;
export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;
export type RegisterWorkshopInput = z.infer<typeof RegisterWorkshopSchema>;
