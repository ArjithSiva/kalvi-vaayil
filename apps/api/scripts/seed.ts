import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { loadConfig } from '../src/config/env.js';
import { connectMongo, disconnectMongo } from '../src/db/mongo.js';
import { createLogger } from '../src/lib/logger.js';
import { AppSettingsModel } from '../src/modules/admin/schema.js';
import { AiConversationModel } from '../src/modules/ai/routes.js';
import { AttendanceModel } from '../src/modules/attendance/schema.js';
import { AuditLogModel, recordAudit } from '../src/modules/audit/schema.js';
import {
  CertificateEventModel,
  CertificateModel,
  CounterModel,
  QuizAttemptModel,
  QuizModel,
} from '../src/modules/certificates/schema.js';
import { CommunityPostModel } from '../src/modules/community/schema.js';
import {
  AnnouncementModel,
  FeedbackModel,
  NotificationModel,
} from '../src/modules/engagement/schema.js';
import { GatePassModel } from '../src/modules/gatepass/schema.js';
import { ensureDefaultOrg } from '../src/modules/orgs/schema.js';
import { RegistrationModel, WaitlistModel } from '../src/modules/registrations/schema.js';
import {
  AssignmentModel,
  AssignmentSubmissionModel,
  ResourceModel,
} from '../src/modules/resources/schema.js';
import { UserModel } from '../src/modules/users/schema.js';
import {
  OrganizerSettingsModel,
  SessionModel,
  WorkshopModel,
} from '../src/modules/workshops/schema.js';

export async function seedDatabase(options?: { password?: string }): Promise<void> {
  const org = await ensureDefaultOrg();
  await AppSettingsModel.findByIdAndUpdate(
    'global',
    {
      $setOnInsert: {
        _id: 'global',
        minAttendancePercent: 80,
        aiPrimaryProvider: 'groq',
      },
    },
    { upsert: true },
  );

  const demoPassword = options?.password ?? process.env.SEED_PASSWORD ?? 'DemoPass!2026';
  const passwordHash = await bcrypt.hash(demoPassword, 12);

  // 1. Users across all roles & states
  const admin = await UserModel.findOneAndUpdate(
    { email: 'admin@kalvivaayil.local' },
    {
      $setOnInsert: {
        orgId: org._id,
        name: 'Kalvi Admin',
        username: 'kalvi-admin',
        passwordHash,
        role: 'admin',
        emailVerified: true,
        language: 'en',
        bio: 'Platform administrator for Kalvi Vaayil v2.',
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  const organizer = await UserModel.findOneAndUpdate(
    { email: 'kathirvel@kalvivaayil.local' },
    {
      $setOnInsert: {
        orgId: org._id,
        name: 'முனைவர் கதிர்வேல்',
        username: 'dr-kathirvel',
        passwordHash,
        role: 'organizer',
        organizerRequestStatus: 'approved',
        emailVerified: true,
        language: 'ta',
        bio: 'Senior faculty & workshop organizer focused on API security and distributed systems.',
        degree: 'Ph.D. Computer Science',
        interests: ['security', 'api', 'distributed-systems'],
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  await OrganizerSettingsModel.findOneAndUpdate(
    { userId: organizer._id },
    {
      $setOnInsert: {
        orgId: org._id,
        isActive: true,
        canHostPhysicalEvents: true,
        maxParticipantsPerWorkshop: 200,
        maxWorkshopsLimit: 50,
        maxWorkshopsPerWeek: 10,
        maxOnlineEventsPerMonth: 20,
        maxPhysicalEventsPerMonth: 10,
      },
    },
    { upsert: true },
  );

  const arun = await UserModel.findOneAndUpdate(
    { email: 'arunmozhi@kalvivaayil.local' },
    {
      $setOnInsert: {
        orgId: org._id,
        name: 'Arunmozhi Selvan',
        username: 'arunmozhi',
        passwordHash,
        role: 'participant',
        emailVerified: true,
        language: 'ta',
        bio: 'Final-year CS student exploring web security, Node.js, and cloud architecture.',
        portfolioPublic: true,
        degree: 'B.E. Computer Science',
        interests: ['security', 'api', 'mongodb', 'react'],
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  const kavitha = await UserModel.findOneAndUpdate(
    { email: 'kavitha@kalvivaayil.local' },
    {
      $setOnInsert: {
        orgId: org._id,
        name: 'Kavitha Raman',
        username: 'kavitha-raman',
        passwordHash,
        role: 'participant',
        emailVerified: true,
        language: 'en',
        bio: 'Full-stack learner passionate about bilingual edtech and AI.',
        portfolioPublic: false,
        degree: 'M.Sc. Data Science',
        interests: ['ai', 'python', 'mongodb', 'typescript'],
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  // Pending organizer request so Admin Console immediately has an item to review
  const surya = await UserModel.findOneAndUpdate(
    { email: 'surya@kalvivaayil.local' },
    {
      $setOnInsert: {
        orgId: org._id,
        name: 'Surya Narayanan',
        username: 'surya-n',
        passwordHash,
        role: 'participant',
        organizerRequestStatus: 'pending',
        emailVerified: true,
        language: 'en',
        bio: 'College club lead applying to host coding workshops.',
        interests: ['react', 'typescript', 'algorithms'],
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  // Dedicated first-login account so forced /change-password lock can be tested without locking admin
  await UserModel.findOneAndUpdate(
    { email: 'firstlogin@kalvivaayil.local' },
    {
      $setOnInsert: {
        orgId: org._id,
        name: 'First Login Demo',
        username: 'first-login',
        passwordHash,
        role: 'participant',
        emailVerified: true,
        mustChangePassword: true,
        language: 'en',
        bio: 'Demo account requiring a password change on first sign-in.',
        portfolioPublic: false,
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  // 2. Workshops & Sessions (hybrid, online, physical, draft)
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  let hybridWs = await WorkshopModel.findOne({ title: 'நவீன வலைப் பாதுகாப்பு மற்றும் API வடிவமைப்பு' });
  if (!hybridWs) {
    const start = new Date(now + 2 * dayMs);
    hybridWs = await WorkshopModel.create({
      orgId: org._id,
      organizerId: organizer._id,
      title: 'நவீன வலைப் பாதுகாப்பு மற்றும் API வடிவமைப்பு',
      description: 'JWT சுழற்சி, OWASP API Top 10, மற்றும் பாதுகாப்பான Node.js/Express வடிவமைப்பு.',
      topics: ['security', 'api', 'jwt'],
      mode: 'hybrid',
      venue: 'அரங்கம் B2, சென்னை',
      capacity: 60,
      status: 'published',
      startDate: start,
      endDate: new Date(start.getTime() + 2 * dayMs),
      durationDays: 2,
      totalClassesCount: 2,
    });
  }

  let onlineWs = await WorkshopModel.findOne({ title: 'MongoDB Indexing & Scalable APIs' });
  if (!onlineWs) {
    const start = new Date(now + 5 * dayMs);
    onlineWs = await WorkshopModel.create({
      orgId: org._id,
      organizerId: organizer._id,
      title: 'MongoDB Indexing & Scalable APIs',
      description:
        'Hands-on ESR compound indexing, atomic counters, outbox pattern, and horizontal scaling.',
      topics: ['mongodb', 'api', 'scaling', 'typescript'],
      mode: 'online',
      venue: '',
      capacity: 120,
      status: 'published',
      startDate: start,
      endDate: new Date(start.getTime() + dayMs),
      durationDays: 1,
      totalClassesCount: 2,
    });
  }

  let physicalWs = await WorkshopModel.findOne({
    title: 'Practical AI Engineering with Groq & Gemini',
  });
  if (!physicalWs) {
    const start = new Date(now + 7 * dayMs);
    physicalWs = await WorkshopModel.create({
      orgId: org._id,
      organizerId: organizer._id,
      title: 'Practical AI Engineering with Groq & Gemini',
      description:
        'Build bilingual RAG pipelines, failover orchestrators, and prompt guardrail evaluations.',
      topics: ['ai', 'python', 'rag', 'security'],
      mode: 'physical',
      venue: 'Main Seminar Hall, Madurai',
      capacity: 40,
      status: 'published',
      startDate: start,
      endDate: new Date(start.getTime() + dayMs),
      durationDays: 1,
      totalClassesCount: 1,
    });
  }

  const draftExists = await WorkshopModel.findOne({ title: 'React 19 & Offline-First PWA Lab' });
  if (!draftExists) {
    await WorkshopModel.create({
      orgId: org._id,
      organizerId: organizer._id,
      title: 'React 19 & Offline-First PWA Lab',
      description:
        'Draft workshop covering View Transitions, service workers, and Tamil typography.',
      topics: ['react', 'pwa', 'typescript'],
      mode: 'online',
      capacity: 80,
      status: 'draft',
      durationDays: 1,
      totalClassesCount: 1,
    });
  }

  let waitlistWs = await WorkshopModel.findOne({ title: 'TypeScript Deep Dive (Full Cohort)' });
  if (!waitlistWs) {
    const start = new Date(now + 9 * dayMs);
    waitlistWs = await WorkshopModel.create({
      orgId: org._id,
      organizerId: organizer._id,
      title: 'TypeScript Deep Dive (Full Cohort)',
      description:
        'Full-capacity workshop demonstrating waitlist promotion, meeting-link gating, and confirmed-only panels.',
      topics: ['typescript', 'contracts', 'zod'],
      mode: 'online',
      venue: '',
      capacity: 2,
      status: 'published',
      startDate: start,
      endDate: new Date(start.getTime() + dayMs),
      durationDays: 1,
      totalClassesCount: 1,
    });
  }

  // Ensure sessions exist for hybridWs
  let hybridSessions = await SessionModel.find({ workshopId: hybridWs._id, deletedAt: null }).sort({
    startTime: 1,
  });
  if (hybridSessions.length === 0) {
    const start = hybridWs.startDate ?? new Date(now + 2 * dayMs);
    hybridSessions = await SessionModel.create([
      {
        orgId: org._id,
        workshopId: hybridWs._id,
        title: 'அமர்வு 1: அங்கீகாரம் மற்றும் JWT சுழற்சி',
        date: start,
        startTime: start,
        endTime: new Date(start.getTime() + 2 * 60 * 60 * 1000),
        attendanceMode: 'qr',
      },
      {
        orgId: org._id,
        workshopId: hybridWs._id,
        title: 'அமர்வு 2: நேரடி ஆய்வகம்',
        date: new Date(start.getTime() + dayMs),
        startTime: new Date(start.getTime() + dayMs),
        endTime: new Date(start.getTime() + dayMs + 2 * 60 * 60 * 1000),
        attendanceMode: 'qr',
      },
    ]);
  }

  const onlineSessions = await SessionModel.countDocuments({
    workshopId: onlineWs._id,
    deletedAt: null,
  });
  if (onlineSessions === 0) {
    const start = onlineWs.startDate ?? new Date(now + 5 * dayMs);
    await SessionModel.create([
      {
        orgId: org._id,
        workshopId: onlineWs._id,
        title: 'Session 1: ESR Compound Indexes',
        date: start,
        startTime: start,
        endTime: new Date(start.getTime() + 90 * 60 * 1000),
        attendanceMode: 'qr',
      },
      {
        orgId: org._id,
        workshopId: onlineWs._id,
        title: 'Session 2: Outbox & Job Queue Architecture',
        date: new Date(start.getTime() + 2 * 60 * 60 * 1000),
        startTime: new Date(start.getTime() + 2 * 60 * 60 * 1000),
        endTime: new Date(start.getTime() + 4 * 60 * 60 * 1000),
        attendanceMode: 'qr',
      },
    ]);
  }

  const physSessions = await SessionModel.countDocuments({
    workshopId: physicalWs._id,
    deletedAt: null,
  });
  if (physSessions === 0) {
    const start = physicalWs.startDate ?? new Date(now + 7 * dayMs);
    await SessionModel.create({
      orgId: org._id,
      workshopId: physicalWs._id,
      title: 'Hands-on Lab: Guardrails & Failover',
      date: start,
      startTime: start,
      endTime: new Date(start.getTime() + 3 * 60 * 60 * 1000),
      attendanceMode: 'qr',
    });
  }

  const waitlistSessions = await SessionModel.countDocuments({
    workshopId: waitlistWs._id,
    deletedAt: null,
  });
  if (waitlistSessions === 0) {
    const start = waitlistWs.startDate ?? new Date(now + 9 * dayMs);
    await SessionModel.create({
      orgId: org._id,
      workshopId: waitlistWs._id,
      title: 'Session 1: Type-Safe Contracts & Inference',
      date: start,
      startTime: start,
      endTime: new Date(start.getTime() + 90 * 60 * 1000),
      meetingLink: 'https://meet.jit.si/kalvi-vaayil-ts-deep-dive',
      attendanceMode: 'qr',
    });
  }

  // 3. Registrations & synced confirmedCount
  const regArunHybrid = await RegistrationModel.findOneAndUpdate(
    { userId: arun._id, workshopId: hybridWs._id },
    {
      $setOnInsert: {
        orgId: org._id,
        status: 'confirmed',
        mode: 'both',
        registeredAt: new Date(now - dayMs),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  await RegistrationModel.findOneAndUpdate(
    { userId: kavitha._id, workshopId: hybridWs._id },
    {
      $setOnInsert: {
        orgId: org._id,
        status: 'confirmed',
        mode: 'online',
        registeredAt: new Date(now - 12 * 60 * 60 * 1000),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  await RegistrationModel.findOneAndUpdate(
    { userId: kavitha._id, workshopId: onlineWs._id },
    {
      $setOnInsert: {
        orgId: org._id,
        status: 'confirmed',
        mode: 'online',
        registeredAt: new Date(now - 6 * 60 * 60 * 1000),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  await RegistrationModel.findOneAndUpdate(
    { userId: arun._id, workshopId: waitlistWs._id },
    {
      $setOnInsert: {
        orgId: org._id,
        status: 'confirmed',
        mode: 'online',
        registeredAt: new Date(now - 5 * 60 * 60 * 1000),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  await RegistrationModel.findOneAndUpdate(
    { userId: kavitha._id, workshopId: waitlistWs._id },
    {
      $setOnInsert: {
        orgId: org._id,
        status: 'confirmed',
        mode: 'online',
        registeredAt: new Date(now - 4 * 60 * 60 * 1000),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  await WaitlistModel.findOneAndUpdate(
    { workshopId: waitlistWs._id, userId: surya._id },
    {
      $setOnInsert: {
        orgId: org._id,
        preferredMode: 'online',
        position: 1,
      },
    },
    { upsert: true },
  );

  for (const ws of [hybridWs, onlineWs, physicalWs, waitlistWs]) {
    const confirmedCount = await RegistrationModel.countDocuments({
      workshopId: ws._id,
      status: 'confirmed',
    });
    await WorkshopModel.findByIdAndUpdate(ws._id, { $set: { confirmedCount } });
  }

  // 4. GatePass for Arunmozhi (hybrid workshop)
  await GatePassModel.findOneAndUpdate(
    { registrationId: regArunHybrid._id },
    {
      $setOnInsert: {
        orgId: org._id,
        workshopId: hybridWs._id,
        userId: arun._id,
        code: crypto
          .createHash('sha256')
          .update('seed-gp-arun-hybrid')
          .digest('base64url')
          .slice(0, 16),
        isValid: true,
      },
    },
    { upsert: true },
  );

  // 5. Attendance for Arunmozhi (100% on hybrid workshop)
  for (const s of hybridSessions) {
    await AttendanceModel.findOneAndUpdate(
      { sessionId: s._id, userId: arun._id },
      {
        $setOnInsert: {
          orgId: org._id,
          workshopId: hybridWs._id,
          status: 'present',
          method: 'qr',
          markedAt: new Date(now - 2 * 60 * 60 * 1000),
        },
      },
      { upsert: true },
    );
  }

  // 6. Server-graded Quiz & passed Attempt
  const quiz = await QuizModel.findOneAndUpdate(
    { workshopId: hybridWs._id },
    {
      $setOnInsert: {
        orgId: org._id,
        workshopId: hybridWs._id,
        title: 'API Security Check',
        passingScore: 60,
        maxAttempts: 3,
        questions: [
          {
            question: 'Why should refresh tokens rotate on every use?',
            options: [
              'To increase payload size',
              'To detect token reuse and revoke compromised sessions',
              'To disable HTTPS',
            ],
            correctOption: 1,
            explanation:
              'Rotating refresh tokens lets the server detect replay attacks immediately.',
            points: 1,
          },
          {
            question: 'Where should correct quiz answers be evaluated?',
            options: ['In browser localStorage', 'In URL query params', 'On the server only'],
            correctOption: 2,
            explanation: 'Never expose correctOption to clients.',
            points: 1,
          },
        ],
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  const attemptExists = await QuizAttemptModel.findOne({ quizId: quiz._id, userId: arun._id });
  if (!attemptExists) {
    await QuizAttemptModel.create({
      quizId: quiz._id,
      workshopId: hybridWs._id,
      userId: arun._id,
      answers: [1, 2],
      scorePercent: 100,
      passed: true,
    });
  }

  // 7. Issued Certificate + Counter + Event
  const year = new Date().getFullYear();
  await CounterModel.findByIdAndUpdate(
    `cert:${org._id.toString()}:${year}`,
    { $max: { seq: 1 } },
    { upsert: true },
  );

  const existingCert = await CertificateModel.findOne({
    workshopId: hybridWs._id,
    userId: arun._id,
  });
  if (!existingCert) {
    const cert = await CertificateModel.create({
      orgId: org._id,
      workshopId: hybridWs._id,
      userId: arun._id,
      certificateNumber: `KV-${year}-000001`,
      verificationId: 'kv-seed-verify-001',
      status: 'issued',
      attendancePercent: 100,
      quizScore: 100,
      pdfPublicId: `certs/KV-${year}-000001`,
      issuedAt: new Date(),
    });
    await CertificateEventModel.create({
      certificateId: cert._id,
      action: 'issued',
      actorId: organizer._id,
      note: 'Seeded sample verified certificate',
    });
  }

  // 8. Announcements, Notifications & Feedback
  const annCount = await AnnouncementModel.countDocuments({ workshopId: hybridWs._id });
  if (annCount === 0) {
    await AnnouncementModel.create({
      orgId: org._id,
      workshopId: hybridWs._id,
      title: 'Welcome to the workshop!',
      content: 'Please bring your laptop and check your Gate Pass before arriving at Hall B2.',
      createdBy: organizer._id,
    });
  }

  const notifCount = await NotificationModel.countDocuments({ userId: arun._id });
  if (notifCount === 0) {
    await NotificationModel.create([
      {
        orgId: org._id,
        userId: arun._id,
        type: 'announcement',
        title: 'Gate Pass ready',
        message: 'Your signed Gate Pass for the API Security workshop is ready.',
        isRead: false,
      },
      {
        orgId: org._id,
        userId: arun._id,
        type: 'certificate',
        title: 'Certificate issued',
        message: `Certificate KV-${year}-000001 is now available under My Certificates.`,
        isRead: false,
      },
    ]);
  }

  await FeedbackModel.findOneAndUpdate(
    { workshopId: hybridWs._id, userId: arun._id },
    {
      $setOnInsert: {
        orgId: org._id,
        organizerId: organizer._id,
        workshopRating: 5,
        organizerRating: 5,
        workshopComment: 'Very clear explanation of JWT rotation and security fundamentals.',
        organizerComment: 'Great bilingual pacing.',
      },
    },
    { upsert: true },
  );

  // Sync feedback rating aggregates onto Workshop and OrganizerSettings
  const [wsStats, orgStats] = await Promise.all([
    FeedbackModel.aggregate([
      { $match: { workshopId: hybridWs._id } },
      { $group: { _id: null, avg: { $avg: '$workshopRating' }, count: { $sum: 1 } } },
    ]),
    FeedbackModel.aggregate([
      { $match: { organizerId: organizer._id } },
      { $group: { _id: null, avg: { $avg: '$organizerRating' }, count: { $sum: 1 } } },
    ]),
  ]);
  if (wsStats[0]) {
    await WorkshopModel.findByIdAndUpdate(hybridWs._id, {
      $set: {
        averageRating: Math.round(wsStats[0].avg * 10) / 10,
        totalRatings: wsStats[0].count,
      },
    });
  }
  if (orgStats[0]) {
    await OrganizerSettingsModel.findOneAndUpdate(
      { userId: organizer._id },
      {
        $set: {
          rating: Math.round(orgStats[0].avg * 10) / 10,
          totalRatings: orgStats[0].count,
        },
      },
    );
  }

  // 8b. External link resources (valid https:// URLs)
  const seedResources = [
    {
      workshopId: hybridWs._id,
      title: 'OWASP API Security Top 10',
      description: 'Reference guide for broken object-level auth, rate limiting, and JWT risks.',
      externalUrl: 'https://owasp.org/API-Security/',
    },
    {
      workshopId: hybridWs._id,
      title: 'RFC 9457 Problem Details for HTTP APIs',
      description: 'Standard error response envelope used across the Kalvi Vaayil API.',
      externalUrl: 'https://www.rfc-editor.org/rfc/rfc9457',
    },
    {
      workshopId: onlineWs._id,
      title: 'MongoDB ESR Indexing Guide',
      description: 'Equality, Sort, Range rule for designing efficient compound indexes.',
      externalUrl: 'https://www.mongodb.com/docs/manual/tutorial/equality-sort-range-guideline/',
    },
  ];
  for (const r of seedResources) {
    await ResourceModel.findOneAndUpdate(
      { workshopId: r.workshopId, title: r.title },
      {
        $setOnInsert: {
          orgId: org._id,
          type: 'link',
          description: r.description,
          externalUrl: r.externalUrl,
          filePublicId: null,
          uploadedBy: organizer._id,
          targetAudience: 'all',
        },
      },
      { upsert: true },
    );
  }

  // 8c. Assignments & submissions in graded / ungraded / unsubmitted states
  const assignment1 = await AssignmentModel.findOneAndUpdate(
    { workshopId: hybridWs._id, title: 'Design a Refresh-Token Rotation Flow' },
    {
      $setOnInsert: {
        orgId: org._id,
        description:
          'Describe how your API rotates refresh tokens atomically and detects token reuse.',
        dueDate: new Date(now + 7 * dayMs),
        maxScore: 50,
        createdBy: organizer._id,
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  await AssignmentModel.findOneAndUpdate(
    { workshopId: hybridWs._id, title: 'Threat-Model Your Express API' },
    {
      $setOnInsert: {
        orgId: org._id,
        description:
          'List three OWASP API Security risks relevant to a workshop platform and their mitigations.',
        dueDate: new Date(now + 14 * dayMs),
        maxScore: 100,
        createdBy: organizer._id,
      },
    },
    { upsert: true },
  );
  await AssignmentSubmissionModel.findOneAndUpdate(
    { assignmentId: assignment1._id, userId: arun._id },
    {
      $setOnInsert: {
        workshopId: hybridWs._id,
        content:
          'Store only SHA-256 hashes of refresh tokens, rotate atomically via findOneAndUpdate, and revoke the whole session family on reuse.',
        filePublicId: null,
        fileName: '',
        score: 46,
        feedback: 'Strong reuse-detection explanation and clear session-family revocation flow.',
        gradedBy: organizer._id,
        gradedAt: new Date(now - 3 * 60 * 60 * 1000),
        submittedAt: new Date(now - 6 * 60 * 60 * 1000),
      },
    },
    { upsert: true },
  );
  await AssignmentSubmissionModel.findOneAndUpdate(
    { assignmentId: assignment1._id, userId: kavitha._id },
    {
      $setOnInsert: {
        workshopId: hybridWs._id,
        content:
          'Draft answer: on every refresh request we issue a new token pair and keep recent hashes to spot replays.',
        filePublicId: null,
        fileName: '',
        score: null,
        feedback: '',
        gradedBy: null,
        gradedAt: null,
        submittedAt: new Date(now - 2 * 60 * 60 * 1000),
      },
    },
    { upsert: true },
  );

  // 8d. Saved AI Tutor conversations (EN + TA) for Arunmozhi
  await AiConversationModel.findOneAndUpdate(
    { userId: arun._id, kind: 'tutor', title: 'JWT refresh token rotation' },
    {
      $setOnInsert: {
        orgId: org._id,
        workshopId: null,
        messages: [
          {
            role: 'user',
            content: 'Why should refresh tokens be rotated on every refresh?',
            createdAt: new Date(now - 5 * 60 * 60 * 1000),
          },
          {
            role: 'assistant',
            content:
              'Rotating refresh tokens ensures each token is single-use. If an attacker replays an older token, the server detects reuse and immediately revokes the whole session family.',
            provider: 'groq',
            model: 'demo-seed',
            failedOver: false,
            createdAt: new Date(now - 5 * 60 * 60 * 1000 + 2000),
          },
        ],
      },
    },
    { upsert: true },
  );
  await AiConversationModel.findOneAndUpdate(
    { userId: arun._id, kind: 'tutor', title: 'MongoDB கூட்டு அட்டவணைகள் (ESR)' },
    {
      $setOnInsert: {
        orgId: org._id,
        workshopId: null,
        messages: [
          {
            role: 'user',
            content: 'MongoDB-இல் ESR விதி என்றால் என்ன?',
            createdAt: new Date(now - 3 * 60 * 60 * 1000),
          },
          {
            role: 'assistant',
            content:
              'ESR என்பது Equality, Sort, Range. முதலில் சமநிலை வடிகட்டல், பின்னர் வரிசைப்படுத்தல், இறுதியாக வரம்புத் தேடல் என அட்டவணை புலங்களை அமைத்தால் வினவல்கள் மிக வேகமாக இயங்கும்.',
            provider: 'gemini',
            model: 'demo-seed',
            failedOver: false,
            createdAt: new Date(now - 3 * 60 * 60 * 1000 + 2000),
          },
        ],
      },
    },
    { upsert: true },
  );

  // 9. Community Post & Reply
  const postCount = await CommunityPostModel.countDocuments({ deletedAt: null });
  if (postCount === 0) {
    const q = await CommunityPostModel.create({
      orgId: org._id,
      workshopId: onlineWs._id,
      authorId: kavitha._id,
      type: 'question',
      content: 'In MongoDB compound indexes, why does Equality come before Sort and Range (ESR)?',
      helpfulUserIds: [arun._id],
    });
    const reply = await CommunityPostModel.create({
      orgId: org._id,
      workshopId: onlineWs._id,
      authorId: organizer._id,
      parentPostId: q._id,
      type: 'discussion',
      content:
        'Equality filters narrow the scan immediately, Sort prevents in-memory sorting, and Range scans the remaining slice efficiently.',
      helpfulUserIds: [kavitha._id],
    });
    q.acceptedAnswerId = reply._id;
    await q.save();
  }

  // 10. Audit log entry (strictly idempotent: insert once per org)
  const existingSeedAudit = await AuditLogModel.exists({
    orgId: org._id,
    action: 'system.seed_completed',
    targetId: org._id.toString(),
  });
  if (!existingSeedAudit) {
    await recordAudit({
      orgId: org._id,
      actorId: admin._id,
      action: 'system.seed_completed',
      targetType: 'org',
      targetId: org._id.toString(),
      ip: '127.0.0.1',
      metadata: { seededAt: new Date().toISOString() },
    });
  }
}

async function main() {
  const config = loadConfig();
  if (config.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') {
    throw new Error('Refusing to seed in production without ALLOW_SEED=true');
  }

  const logger = createLogger(config.LOG_LEVEL);
  await connectMongo(config, logger);
  try {
    await seedDatabase();
    logger.info(
      {
        users: [
          'admin@kalvivaayil.local',
          'kathirvel@kalvivaayil.local',
          'arunmozhi@kalvivaayil.local (public portfolio)',
          'kavitha@kalvivaayil.local (private portfolio)',
          'surya@kalvivaayil.local (pending organizer + waitlisted)',
          'firstlogin@kalvivaayil.local (mustChangePassword: true)',
        ],
        passwordEnv: 'SEED_PASSWORD (default DemoPass!2026)',
      },
      'Seed completed safely (idempotent)',
    );
  } finally {
    await disconnectMongo();
  }
}

// Windows-safe direct-execution guard so importing seedDatabase() never runs the CLI.
const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main().catch((err) => {
    console.error('seed failed:', err);
    process.exit(1);
  });
}
