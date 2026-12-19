import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MemoryKeyValueAdapter } from '../src/adapters/memoryKeyValue.js';
import { MemoryMailerAdapter } from '../src/adapters/memoryMailer.js';
import { MemoryStorageAdapter } from '../src/adapters/memoryStorage.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { AttendanceModel } from '../src/modules/attendance/schema.js';
import { AuthService } from '../src/modules/auth/service.js';
import { CertificateEventModel } from '../src/modules/certificates/schema.js';
import { UserModel } from '../src/modules/users/schema.js';
import { SessionModel } from '../src/modules/workshops/schema.js';
import { OutboxEventModel } from '../src/platform/outbox.js';

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;
const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_certs_test' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  for (const key of Object.keys(mongoose.connection.collections)) {
    await mongoose.connection.collections[key]!.deleteMany({});
  }
  const authService = new AuthService(
    config,
    new MemoryMailerAdapter(),
    new MemoryStorageAdapter(),
  );
  app = createApp({
    config,
    logger: createLogger('silent'),
    checkMongo: async () => true,
    checkKeyValue: async () => true,
    authService,
    keyValue: new MemoryKeyValueAdapter(),
  });
});

describe('Phase 5 Quizzes & Certificates', () => {
  it('runs full flow: server-graded quiz -> idempotent issue -> HMAC verify -> revoke', async () => {
    const orgReg = await request(app).post('/api/v1/auth/register').send({
      email: 'org@kv.edu',
      password: 'Str0ngPassword!23',
      name: 'Dr. Kathir',
    });
    await UserModel.findByIdAndUpdate(orgReg.body.user.id, { $set: { role: 'organizer' } });
    const orgToken = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'org@kv.edu', password: 'Str0ngPassword!23' })
    ).body.tokens.accessToken as string;

    const studentReg = await request(app).post('/api/v1/auth/register').send({
      email: 'arun@kv.edu',
      password: 'Str0ngPassword!23',
      name: 'அருண்மொழிச் செல்வன்',
    });
    const studentToken = studentReg.body.tokens.accessToken as string;

    const ws = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ title: 'தமிழ் API வடிவமைப்பு', mode: 'online', capacity: 50 });
    const workshopId = ws.body._id as string;

    // Learners must be registered to reach quizzes: draft -> published -> register
    const publish = await request(app)
      .patch(`/api/v1/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'published' });
    expect(publish.status).toBe(200);

    // Before registering, quiz access is refused
    const early = await request(app)
      .get(`/api/v1/certificates/workshops/${workshopId}/quiz`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(early.status).toBe(403);

    const joined = await request(app)
      .post(`/api/v1/registrations/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ mode: 'online' });
    expect(joined.status).toBe(201);

    const session = await SessionModel.create({
      orgId: ws.body.orgId,
      workshopId,
      title: 'Session 1',
      date: new Date(),
      startTime: new Date(),
      endTime: new Date(Date.now() + 3600_000),
    });

    await AttendanceModel.create({
      orgId: ws.body.orgId,
      sessionId: session._id,
      workshopId,
      userId: studentReg.body.user.id,
      status: 'present',
      method: 'qr',
    });

    // Before any quiz exists, organizer manage endpoint returns 200 { quiz: null }
    const emptyManage = await request(app)
      .get(`/api/v1/certificates/workshops/${workshopId}/quiz/manage`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(emptyManage.status).toBe(200);
    expect(emptyManage.body).toEqual({ quiz: null });

    // Out-of-range correctOption is rejected by CreateQuizSchema
    const badQuiz = await request(app)
      .put(`/api/v1/certificates/workshops/${workshopId}/quiz`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Bad Quiz',
        questions: [
          {
            question: 'Out of range?',
            options: ['A', 'B'],
            correctOption: 2,
          },
        ],
      });
    expect(badQuiz.status).toBe(400);

    // Organizer authors quiz
    await request(app)
      .put(`/api/v1/certificates/workshops/${workshopId}/quiz`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Final Quiz',
        passingScore: 50,
        questions: [
          {
            question: 'What is JWT?',
            options: ['Token', 'DB', 'CSS', 'HTML'],
            correctOption: 0,
            explanation: 'JSON Web Token',
            points: 1,
          },
        ],
      });

    // Organizer manage endpoint returns full quiz including correctOption & explanation
    const manageView = await request(app)
      .get(`/api/v1/certificates/workshops/${workshopId}/quiz/manage`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(manageView.status).toBe(200);
    expect(manageView.body.quiz.questions[0].correctOption).toBe(0);
    expect(manageView.body.quiz.questions[0].explanation).toBe('JSON Web Token');

    // Participant cannot access quiz/manage
    const studentManage = await request(app)
      .get(`/api/v1/certificates/workshops/${workshopId}/quiz/manage`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentManage.status).toBe(403);

    // Participant fetches quiz — correctOption and explanation MUST NOT be exposed
    const quizView = await request(app)
      .get(`/api/v1/certificates/workshops/${workshopId}/quiz`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(quizView.status).toBe(200);
    expect(quizView.body.questions[0].correctOption).toBeUndefined();
    expect(quizView.body.questions[0].explanation).toBeUndefined();

    // Server grades attempt
    const submit = await request(app)
      .post(`/api/v1/certificates/workshops/${workshopId}/quiz/submit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answers: [0] });
    expect(submit.status).toBe(201);
    expect(submit.body.passed).toBe(true);
    expect(submit.body.scorePercent).toBe(100);

    // Issue certificate & enqueue render job in outbox
    const issued = await request(app)
      .post(`/api/v1/certificates/workshops/${workshopId}/evaluate`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(issued.status).toBe(201);
    expect(issued.body.certificate.certificateNumber).toMatch(/^KV-\d{4}-000001$/);
    const outboxJobs = await OutboxEventModel.find({ eventType: 'certificate.render' });
    expect(outboxJobs).toHaveLength(1);

    // Idempotent second call returns same cert
    const again = await request(app)
      .post(`/api/v1/certificates/workshops/${workshopId}/evaluate`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(again.body.certificate.certificateNumber).toBe(
      issued.body.certificate.certificateNumber,
    );

    // Public HMAC-signed verify
    const { verificationId } = issued.body.certificate;
    const sig = issued.body.signature as string;
    const okVerify = await request(app).get(
      `/api/v1/certificates/verify/${verificationId}?s=${sig}`,
    );
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.status).toBe('valid');
    expect(okVerify.body.participantName).toBe('அருண்மொழிச் செல்வன்');

    const badVerify = await request(app).get(
      `/api/v1/certificates/verify/${verificationId}?s=tampered`,
    );
    expect(badVerify.status).toBe(404);

    // Revoke certificate
    const revoke = await request(app)
      .post(`/api/v1/certificates/${issued.body.certificate._id}/revoke`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ reason: 'Issued in error' });
    expect(revoke.status).toBe(200);

    const revokedVerify = await request(app).get(
      `/api/v1/certificates/verify/${verificationId}?s=${sig}`,
    );
    expect(revokedVerify.status).toBe(200);
    expect(revokedVerify.body.status).toBe('revoked');

    const events = await CertificateEventModel.find({ certificateId: issued.body.certificate._id });
    expect(events.map((e) => e.action)).toEqual(expect.arrayContaining(['issued', 'revoked']));
  });
});
