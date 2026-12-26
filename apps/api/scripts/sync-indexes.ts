import { loadConfig } from '../src/config/env.js';
import { connectMongo, disconnectMongo } from '../src/db/mongo.js';
import { createLogger } from '../src/lib/logger.js';
import { AuditLogModel } from '../src/modules/audit/schema.js';
import { AppSettingsModel } from '../src/modules/admin/schema.js';
import { AiModelModel } from '../src/modules/ai/catalog.js';
import { AiConversationModel } from '../src/modules/ai/routes.js';
import {
  AttendanceModel,
  PresenceChallengeModel,
  PresenceCheckModel,
} from '../src/modules/attendance/schema.js';
import { SessionModel } from '../src/modules/auth/sessions.js';
import {
  CertificateEventModel,
  CertificateModel,
  QuizAttemptModel,
  QuizModel,
} from '../src/modules/certificates/schema.js';
import { CommunityPostModel, ReportModel } from '../src/modules/community/schema.js';
import {
  CourseModuleModel,
  LearningPathModel,
  LessonProgressModel,
} from '../src/modules/courses/schema.js';
import {
  AnnouncementModel,
  FeedbackModel,
  NotificationModel,
} from '../src/modules/engagement/schema.js';
import { GatePassModel } from '../src/modules/gatepass/schema.js';
import { LiveIntervalModel, LiveWebhookEventModel } from '../src/modules/live/schema.js';
import { OrgModel } from '../src/modules/orgs/schema.js';
import { RegistrationModel, WaitlistModel } from '../src/modules/registrations/schema.js';
import {
  AssignmentModel,
  AssignmentSubmissionModel,
  ResourceModel,
} from '../src/modules/resources/schema.js';
import { UserModel, VerificationTokenModel } from '../src/modules/users/schema.js';
import {
  OrganizerSettingsModel,
  SessionModel as WorkshopSessionModel,
  WorkshopModel,
} from '../src/modules/workshops/schema.js';
import { OutboxEventModel } from '../src/platform/outbox.js';
import { SchedulerLeaseModel } from '../src/platform/schedulerLease.js';

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  logger.info({ dbName: config.MONGODB_DB_NAME }, 'Syncing MongoDB indexes');
  await connectMongo(config, logger);

  const models = [
    OrgModel,
    UserModel,
    VerificationTokenModel,
    SessionModel,
    AuditLogModel,
    AppSettingsModel,
    OrganizerSettingsModel,
    WorkshopModel,
    WorkshopSessionModel,
    RegistrationModel,
    WaitlistModel,
    AttendanceModel,
    PresenceChallengeModel,
    PresenceCheckModel,
    LiveIntervalModel,
    LiveWebhookEventModel,
    CourseModuleModel,
    LessonProgressModel,
    LearningPathModel,
    GatePassModel,
    AnnouncementModel,
    NotificationModel,
    FeedbackModel,
    ResourceModel,
    AssignmentModel,
    AssignmentSubmissionModel,
    QuizModel,
    QuizAttemptModel,
    CertificateModel,
    CertificateEventModel,
    CommunityPostModel,
    ReportModel,
    AiModelModel,
    AiConversationModel,
    OutboxEventModel,
    SchedulerLeaseModel,
  ];

  for (const model of models) {
    await model.syncIndexes();
    logger.info({ collection: model.collection.name }, 'Synced indexes');
  }

  await disconnectMongo();
  logger.info('All indexes synced successfully');
}

main().catch((err) => {
  console.error('sync-indexes failed:', err);
  process.exit(1);
});
