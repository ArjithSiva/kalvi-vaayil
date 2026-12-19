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
import { refreshProviderCatalog } from '../src/modules/ai/catalog.js';
import { AuthService } from '../src/modules/auth/service.js';
import { NotificationModel } from '../src/modules/engagement/schema.js';
import { UserModel } from '../src/modules/users/schema.js';
import {
  OrganizerSettingsModel,
  SessionModel,
  WorkshopModel,
} from '../src/modules/workshops/schema.js';
import type { LlmProviderPort } from '../src/ports/llm.js';

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;
let stubProvider: LlmProviderPort;

const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });

async function makeUser(email: string, name: string, role?: 'organizer' | 'admin') {
  const reg = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'Str0ngPassword!23',
    name,
  });
  if (role) {
    await UserModel.findByIdAndUpdate(reg.body.user.id, { $set: { role } });
    const login = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'Str0ngPassword!23',
    });
    return { token: login.body.tokens.accessToken as string, user: login.body.user };
  }
  return { token: reg.body.tokens.accessToken as string, user: reg.body.user };
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_full_audit_test' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  for (const key of Object.keys(mongoose.connection.collections)) {
    await mongoose.connection.collections[key]!.deleteMany({});
  }
  stubProvider = {
    name: 'groq',
    listModels: async () => [
      { provider: 'groq', id: 'stub-chat', label: 'Stub Chat', contextWindow: 16384, kind: 'chat' },
    ],
    generate: async (req) => ({
      text: `Stub tutor answer for: ${req.messages[req.messages.length - 1]?.content ?? ''}`,
      model: req.model,
      provider: 'groq',
    }),
  };
  await refreshProviderCatalog(stubProvider);
  const storage = new MemoryStorageAdapter();
  const authService = new AuthService(config, new MemoryMailerAdapter(), storage);
  app = createApp({
    config,
    logger: createLogger('silent'),
    checkMongo: async () => true,
    checkKeyValue: async () => true,
    authService,
    keyValue: new MemoryKeyValueAdapter(),
    storage,
    llmProviders: [stubProvider],
  });
});

describe('Security fixes & full feature verification', () => {
  it('returns 400 INVALID_ID for malformed ObjectIds instead of 500', async () => {
    const res = await request(app).get('/api/v1/workshops/not-a-valid-id');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_ID');
  });

  it('prevents cross-organizer tampering on quizzes, attendance, and PATCH physical bypass', async () => {
    const orgA = await makeUser('a@kv.edu', 'Org A', 'organizer');
    const orgB = await makeUser('b@kv.edu', 'Org B', 'organizer');

    await OrganizerSettingsModel.create({
      orgId: orgA.user.orgId,
      userId: orgA.user.id,
      canHostPhysicalEvents: false,
    });

    const ws = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${orgA.token}`)
      .send({ title: 'Org A Workshop', mode: 'online', capacity: 20 });
    const workshopId = ws.body._id as string;

    // Org A cannot bypass physical permission via PATCH
    const bypass = await request(app)
      .patch(`/api/v1/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${orgA.token}`)
      .send({ mode: 'physical' });
    expect(bypass.status).toBe(403);
    expect(bypass.body.code).toBe('PHYSICAL_NOT_ALLOWED');

    // Org B cannot edit Org A's quiz
    const quizTamper = await request(app)
      .put(`/api/v1/certificates/workshops/${workshopId}/quiz`)
      .set('Authorization', `Bearer ${orgB.token}`)
      .send({
        title: 'Hijacked',
        questions: [{ question: 'Q?', options: ['A', 'B'], correctOption: 0, points: 1 }],
      });
    expect(quizTamper.status).toBe(403);

    const session = await SessionModel.create({
      orgId: ws.body.orgId,
      workshopId,
      title: 'S1',
      date: new Date(),
      startTime: new Date(),
      endTime: new Date(Date.now() + 3600_000),
    });

    // Org B cannot mark attendance on Org A's session
    const attTamper = await request(app)
      .post(`/api/v1/attendance/sessions/${session._id}/manual`)
      .set('Authorization', `Bearer ${orgB.token}`)
      .send({ marks: [{ userId: orgB.user.id, status: 'present' }] });
    expect(attTamper.status).toBe(403);
  });

  it('wires AI Tutor, Engagement (announcements + feedback), GatePass, Resources, Community, and Recs', async () => {
    const org = await makeUser('host@kv.edu', 'Host', 'organizer');
    const student = await makeUser('stu@kv.edu', 'Arjun');
    await OrganizerSettingsModel.create({
      orgId: org.user.orgId,
      userId: org.user.id,
      canHostPhysicalEvents: true,
    });

    // Update student interests for recommendations
    await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ interests: ['security', 'api'] });

    // Create published hybrid workshop + session
    const ws = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${org.token}`)
      .send({
        title: 'API Security',
        topics: ['security', 'api'],
        mode: 'hybrid',
        venue: 'Hall B2',
        capacity: 10,
      });
    const workshopId = ws.body._id as string;
    await request(app)
      .patch(`/api/v1/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${org.token}`)
      .send({ status: 'published' });
    await SessionModel.create({
      orgId: ws.body.orgId,
      workshopId,
      title: 'Day 1',
      date: new Date(),
      startTime: new Date(),
      endTime: new Date(Date.now() + 3600_000),
    });

    // Recommendations sees the workshop before registering
    const recs = await request(app)
      .get('/api/v1/recommendations')
      .set('Authorization', `Bearer ${student.token}`);
    expect(recs.status).toBe(200);
    expect(recs.body.items[0].workshopId).toBe(workshopId);

    // Register student
    const reg = await request(app)
      .post(`/api/v1/registrations/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ mode: 'physical' });
    expect(reg.status).toBe(201);

    // Gate pass issue + scan once + replay rejected
    const gp = await request(app)
      .get(`/api/v1/gatepass/workshops/${workshopId}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(gp.status).toBe(200);
    const scan1 = await request(app)
      .post('/api/v1/gatepass/scan')
      .set('Authorization', `Bearer ${org.token}`)
      .send({ token: gp.body.token });
    expect(scan1.status).toBe(200);
    const scan2 = await request(app)
      .post('/api/v1/gatepass/scan')
      .set('Authorization', `Bearer ${org.token}`)
      .send({ token: gp.body.token });
    expect(scan2.status).toBe(409);

    // Announcement creates in-app notification
    const ann = await request(app)
      .post(`/api/v1/engagement/workshops/${workshopId}/announcements`)
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'Welcome', content: 'Bring your laptops.' });
    expect(ann.status).toBe(201);
    const notifCount = await NotificationModel.countDocuments({ userId: student.user.id });
    expect(notifCount).toBe(1);

    // Feedback updates BOTH Workshop.averageRating and OrganizerSettings.rating
    const fb = await request(app)
      .post(`/api/v1/engagement/workshops/${workshopId}/feedback`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ workshopRating: 5, organizerRating: 4, workshopComment: 'Great!' });
    expect(fb.status).toBe(201);
    const updatedWs = await WorkshopModel.findById(workshopId);
    const updatedOrg = await OrganizerSettingsModel.findOne({ userId: org.user.id });
    expect(updatedWs?.averageRating).toBe(5);
    expect(updatedOrg?.rating).toBe(4);

    // Learner can fetch their own submitted feedback
    const myFb = await request(app)
      .get(`/api/v1/engagement/workshops/${workshopId}/feedback/me`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(myFb.status).toBe(200);
    expect(myFb.body.feedback?.workshopRating).toBe(5);

    // Unregistered user cannot submit feedback
    const outsider = await makeUser('outsider@kv.edu', 'Outsider');
    const outsiderFb = await request(app)
      .post(`/api/v1/engagement/workshops/${workshopId}/feedback`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ workshopRating: 3, organizerRating: 3 });
    expect(outsiderFb.status).toBe(403);

    // Resource upload ticket + create + assignment submit + grade
    const ticket = await request(app)
      .post(`/api/v1/learning/workshops/${workshopId}/resources/upload-ticket`)
      .set('Authorization', `Bearer ${org.token}`);
    expect(ticket.status).toBe(200);
    const resCreated = await request(app)
      .post(`/api/v1/learning/workshops/${workshopId}/resources`)
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'Slides', type: 'pdf', filePublicId: ticket.body.publicId });
    expect(resCreated.status).toBe(201);

    const assignment = await request(app)
      .post(`/api/v1/learning/workshops/${workshopId}/assignments`)
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'Lab 1', maxScore: 50 });
    expect(assignment.status).toBe(201);
    const asgnTicket = await request(app)
      .post(`/api/v1/learning/assignments/${assignment.body._id}/upload-ticket`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(asgnTicket.status).toBe(200);
    expect(asgnTicket.body.publicId).toContain(
      `workshops/${workshopId}/assignments/${assignment.body._id}/`,
    );

    const beforeSub = await request(app)
      .get(`/api/v1/learning/assignments/${assignment.body._id}/my-submission`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(beforeSub.status).toBe(200);
    expect(beforeSub.body).toEqual({ submission: null });

    const sub = await request(app)
      .post(`/api/v1/learning/assignments/${assignment.body._id}/submit`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ content: 'My JWT implementation' });
    expect(sub.status).toBe(201);
    const badGrade = await request(app)
      .post(`/api/v1/learning/assignments/${assignment.body._id}/grade`)
      .set('Authorization', `Bearer ${org.token}`)
      .send({ userId: student.user.id, score: 80 });
    expect(badGrade.status).toBe(400);
    const okGrade = await request(app)
      .post(`/api/v1/learning/assignments/${assignment.body._id}/grade`)
      .set('Authorization', `Bearer ${org.token}`)
      .send({ userId: student.user.id, score: 45, feedback: 'Well done' });
    expect(okGrade.status).toBe(200);

    const afterSub = await request(app)
      .get(`/api/v1/learning/assignments/${assignment.body._id}/my-submission`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(afterSub.status).toBe(200);
    expect(afterSub.body.submission?.score).toBe(45);
    expect(afterSub.body.submission?.feedback).toBe('Well done');

    // Resubmission after grading is blocked with 409
    const resubmit = await request(app)
      .post(`/api/v1/learning/assignments/${assignment.body._id}/submit`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ content: 'Trying to overwrite graded answer' });
    expect(resubmit.status).toBe(409);

    // Upload ticket after grading is also blocked with 409
    const reTicket = await request(app)
      .post(`/api/v1/learning/assignments/${assignment.body._id}/upload-ticket`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(reTicket.status).toBe(409);
    expect(reTicket.body.code).toBe('ALREADY_GRADED');

    // Grading a learner who never submitted returns 404 (no phantom upsert)
    const missingGrade = await request(app)
      .post(`/api/v1/learning/assignments/${assignment.body._id}/grade`)
      .set('Authorization', `Bearer ${org.token}`)
      .send({ userId: outsider.user.id, score: 10 });
    expect(missingGrade.status).toBe(404);
    expect(missingGrade.body.code).toBe('SUBMISSION_NOT_FOUND');

    // AI Tutor refuses omelet, answers study question, saves conversation
    const refused = await request(app)
      .post('/api/v1/ai/tutor')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ message: 'How to make an omelet?' });
    expect(refused.status).toBe(200);
    expect(refused.body.refused).toBe(true);

    const answered = await request(app)
      .post('/api/v1/ai/tutor')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ message: 'Explain JWT token rotation' });
    expect(answered.status).toBe(200);
    expect(answered.body.refused).toBe(false);
    expect(answered.body.conversationId).toBeTruthy();

    // Conversations list supports strict ?kind= filtering
    const tutorConvs = await request(app)
      .get('/api/v1/ai/conversations?kind=tutor')
      .set('Authorization', `Bearer ${student.token}`);
    expect(tutorConvs.status).toBe(200);
    expect(tutorConvs.body.items).toHaveLength(1);
    const badKind = await request(app)
      .get('/api/v1/ai/conversations?kind=invalid')
      .set('Authorization', `Bearer ${student.token}`);
    expect(badKind.status).toBe(400);

    // Community: post, reply, accept answer, helpful
    const post = await request(app)
      .post('/api/v1/community/posts')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ workshopId, type: 'question', content: 'How do refresh tokens expire?' });
    expect(post.status).toBe(201);
    const reply = await request(app)
      .post('/api/v1/community/posts')
      .set('Authorization', `Bearer ${org.token}`)
      .send({
        workshopId,
        parentPostId: post.body._id,
        type: 'discussion',
        content: 'After 30 days.',
      });
    expect(reply.status).toBe(201);
    const accept = await request(app)
      .post(`/api/v1/community/posts/${post.body._id}/accept`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ answerPostId: reply.body._id });
    expect(accept.status).toBe(200);
  });

  it('enforces mustChangePassword server-side with strict method+path allowlist', async () => {
    const locked = await makeUser('locked@kv.edu', 'Locked User');
    await UserModel.findByIdAndUpdate(locked.user.id, { $set: { mustChangePassword: true } });

    // Allowed: GET /api/v1/auth/me (including query string)
    const me = await request(app)
      .get('/api/v1/auth/me?check=1')
      .set('Authorization', `Bearer ${locked.token}`);
    expect(me.status).toBe(200);

    // Blocked: DELETE /api/v1/auth/me (same path, different method)
    const delMe = await request(app)
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${locked.token}`)
      .send({ password: 'Str0ngPassword!23' });
    expect(delMe.status).toBe(403);
    expect(delMe.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Blocked: unrelated authenticated endpoint
    const recs = await request(app)
      .get('/api/v1/recommendations')
      .set('Authorization', `Bearer ${locked.token}`);
    expect(recs.status).toBe(403);
    expect(recs.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Allowed: PUT /api/v1/auth/password unlocks the account
    const changed = await request(app)
      .put('/api/v1/auth/password')
      .set('Authorization', `Bearer ${locked.token}`)
      .send({ currentPassword: 'Str0ngPassword!23', newPassword: 'NewStr0ngPassword!45' });
    expect(changed.status).toBe(200);

    const newToken = changed.body.accessToken as string;
    const recsAfter = await request(app)
      .get('/api/v1/recommendations')
      .set('Authorization', `Bearer ${newToken}`);
    expect(recsAfter.status).toBe(200);
  });

  it('fails closed with 401 when the user account is soft-deleted', async () => {
    const u = await makeUser('gone@kv.edu', 'Gone User');
    await UserModel.findByIdAndUpdate(u.user.id, { $set: { deletedAt: new Date() } });
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${u.token}`);
    expect(res.status).toBe(401);
  });

  it('rejects path traversal and percent-encoded traversal in resource filePublicId', async () => {
    const org = await makeUser('trav@kv.edu', 'Org', 'organizer');
    const ws = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'Traversal Test', mode: 'online', capacity: 10 });
    const workshopId = ws.body._id as string;

    for (const badId of [
      `workshops/${workshopId}/../other/secret.pdf`,
      `workshops/${workshopId}/%2e%2e/other/secret.pdf`,
      `workshops/${workshopId}/foo\\bar.pdf`,
      `workshops/${workshopId}/foo%5cbar.pdf`,
    ]) {
      const r = await request(app)
        .post(`/api/v1/learning/workshops/${workshopId}/resources`)
        .set('Authorization', `Bearer ${org.token}`)
        .send({ title: 'Bad', type: 'pdf', filePublicId: badId });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('INVALID_FILE');
    }
  });

  it('requires confirmed registration and non-deleted workshop on certificate evaluate, and rate-limits verify', async () => {
    const org = await makeUser('certorg@kv.edu', 'Org', 'organizer');
    const outsider = await makeUser('certout@kv.edu', 'Outsider');
    const ws = await request(app)
      .post('/api/v1/workshops')
      .set('Authorization', `Bearer ${org.token}`)
      .send({ title: 'Cert Test', mode: 'online', capacity: 10 });
    const workshopId = ws.body._id as string;

    const unreg = await request(app)
      .post(`/api/v1/certificates/workshops/${workshopId}/evaluate`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(unreg.status).toBe(403);
    expect(unreg.body.code).toBe('NOT_REGISTERED');

    await WorkshopModel.findByIdAndUpdate(workshopId, { $set: { deletedAt: new Date() } });
    const deletedRes = await request(app)
      .post(`/api/v1/certificates/workshops/${workshopId}/evaluate`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(deletedRes.status).toBe(404);
    expect(deletedRes.body.code).toBe('WORKSHOP_NOT_FOUND');

    // Public verify endpoint sets rate-limit headers
    const verifyRes = await request(app).get('/api/v1/certificates/verify/nonexistent');
    expect(verifyRes.status).toBe(404);
    expect(verifyRes.headers['x-ratelimit-limit']).toBe('60');
  });
});
