import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { LiveModeSchema } from './workshops.js';

extendZodWithOpenApi(z);

export const LiveParticipantRoleSchema = z.enum(['host', 'participant']);

export const LiveStatusResponseSchema = z
  .object({
    configured: z.boolean(),
    liveMode: LiveModeSchema,
    sessionId: z.string(),
    sessionTitle: z.string(),
    roomName: z.string(),
    roomActive: z.boolean(),
    canJoin: z.boolean(),
    isHost: z.boolean(),
    participantCount: z.number().int().min(0),
    fallbackUrl: z.string(),
    attendanceThresholdPct: z.number().int().min(10).max(100),
    scheduledMinutes: z.number().int().min(1),
  })
  .openapi('LiveStatusResponse');

export const LiveTokenResponseSchema = z
  .object({
    token: z.string().min(1),
    serverUrl: z.string().min(1),
    roomName: z.string().min(1),
    sessionId: z.string().min(1),
    participantIdentity: z.string().min(1),
    role: LiveParticipantRoleSchema,
  })
  .openapi('LiveTokenResponse');

export const LiveHeartbeatSchema = z
  .object({
    action: z.enum(['join', 'heartbeat', 'leave']),
    sessionId: z.string().optional(),
  })
  .openapi('LiveHeartbeat');

export const LiveAttendanceItemSchema = z.object({
  userId: z.string(),
  name: z.string(),
  attendedSeconds: z.number().min(0),
  attendedMinutes: z.number().min(0),
  thresholdSeconds: z.number().min(0),
  progressPct: z.number().min(0).max(100),
  status: z.enum(['present', 'absent', 'none']),
  source: z.enum(['livekit_auto', 'manual', 'qr', 'csv', 'presence', 'none']),
  inProgress: z.boolean(),
});

export const LiveAttendanceSummarySchema = z
  .object({
    workshopId: z.string(),
    sessionId: z.string(),
    thresholdPct: z.number().int().min(10).max(100),
    scheduledMinutes: z.number().int().min(1),
    items: z.array(LiveAttendanceItemSchema),
  })
  .openapi('LiveAttendanceSummary');

export const LiveRecalculateSchema = z
  .object({
    sessionId: z.string().optional(),
    overwriteManual: z.boolean().default(false),
  })
  .openapi('LiveRecalculate');

export type LiveParticipantRole = z.infer<typeof LiveParticipantRoleSchema>;
export type LiveStatusResponse = z.infer<typeof LiveStatusResponseSchema>;
export type LiveTokenResponse = z.infer<typeof LiveTokenResponseSchema>;
export type LiveHeartbeatInput = z.infer<typeof LiveHeartbeatSchema>;
export type LiveAttendanceItem = z.infer<typeof LiveAttendanceItemSchema>;
export type LiveAttendanceSummary = z.infer<typeof LiveAttendanceSummarySchema>;
