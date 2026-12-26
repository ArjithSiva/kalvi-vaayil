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
import { rankModels } from '../src/modules/ai/catalog.js';
import { consumeDailyQuota } from '../src/modules/ai/quota.js';
import { AuthService } from '../src/modules/auth/service.js';
import { dropLegacyQuizIndex, QuizModel } from '../src/modules/certificates/schema.js';
import { documentText } from '../src/modules/resources/extractText.js';
import { AssignmentSubmissionModel, ResourceModel } from '../src/modules/resources/schema.js';
import { cleanupStorage, shouldStartStorageCleanup } from '../src/modules/system/storageCleanup.js';
import { UserModel } from '../src/modules/users/schema.js';

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;
let storage: MemoryStorageAdapter;
let kv: MemoryKeyValueAdapter;
const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
const PASSWORD = 'Str0ngPassword!23';
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function registerUser(email: string, role?: 'organizer' | 'admin') {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, password: PASSWORD, name: email.split('@')[0] });
  if (role) {
    await UserModel.findByIdAndUpdate(res.body.user.id, { $set: { role } });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return { token: login.body.tokens.accessToken as string, id: res.body.user.id as string };
  }
  return { token: res.body.tokens.accessToken as string, id: res.body.user.id as string };
}

/** An organizer with a published online workshop, a registered learner and an outsider. */
async function classroom() {
  const organizer = await registerUser('org@kv.edu', 'organizer');
  const learner = await registerUser('learner@kv.edu');
  const outsider = await registerUser('outsider@kv.edu');
  const ws = await request(app)
    .post('/api/v1/workshops')
    .set(auth(organizer.token))
    .send({
      title: 'Palm leaf writing',
      description: 'A hands on workshop about writing on palm leaves.',
      mode: 'online',
      capacity: 10,
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 90_000_000).toISOString(),
    });
  expect(ws.status).toBe(201);
  const id = ws.body._id as string;
  await request(app)
    .patch(`/api/v1/workshops/${id}`)
    .set(auth(organizer.token))
    .send({ status: 'published' })
    .expect(200);
  await request(app)
    .post(`/api/v1/registrations/workshops/${id}`)
    .set(auth(learner.token))
    .send({ mode: 'online' })
    .expect(201);
  return { id, organizer, learner, outsider };
}

const quizBody = (title: string) => ({
  title,
  passingScore: 100,
  questions: [{ question: 'Pick the first', options: ['yes', 'no'], correctOption: 0 }],
});

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'kalvi_features_test' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  for (const key of Object.keys(mongoose.connection.collections)) {
    await mongoose.connection.collections[key]!.deleteMany({});
  }
  storage = new MemoryStorageAdapter();
  kv = new MemoryKeyValueAdapter();
  app = createApp({
    config,
    logger: createLogger('silent'),
    checkMongo: async () => true,
    checkKeyValue: async () => true,
    authService: new AuthService(config, new MemoryMailerAdapter(), storage),
    keyValue: kv,
    storage,
    llmProviders: [],
  });
});

describe('Workshop community board', () => {
  it('keeps a workshop board private and reserves announcements for organizers', async () => {
    const { id, organizer, learner, outsider } = await classroom();
    const question = await request(app)
      .post('/api/v1/community/posts')
      .set(auth(learner.token))
      .send({ workshopId: id, content: 'Which leaf do we use?' })
      .expect(201);

    await request(app).get(`/api/v1/community/posts?workshopId=${id}`).expect(403);
    await request(app)
      .get(`/api/v1/community/posts?workshopId=${id}`)
      .set(auth(outsider.token))
      .expect(403);
    await request(app).get(`/api/v1/community/posts/${question.body._id}/replies`).expect(404);
    const publicBoard = await request(app).get('/api/v1/community/posts').expect(200);
    expect(publicBoard.body.items).toHaveLength(0);

    await request(app)
      .post('/api/v1/community/posts')
      .set(auth(learner.token))
      .send({ workshopId: id, type: 'announcement', content: 'Fake notice' })
      .expect(403);

    const reply = await request(app)
      .post('/api/v1/community/posts')
      .set(auth(organizer.token))
      .send({ parentPostId: question.body._id, content: 'Dried palmyra leaf.' })
      .expect(201);
    expect(reply.body.workshopId).toBe(id);
    await request(app)
      .post(`/api/v1/community/posts/${question.body._id}/accept`)
      .set(auth(learner.token))
      .send({ answerPostId: question.body._id })
      .expect(404);
    await request(app)
      .post(`/api/v1/community/posts/${question.body._id}/accept`)
      .set(auth(learner.token))
      .send({ answerPostId: reply.body._id })
      .expect(200);
  });
});

describe('Quizzes', () => {
  it('supports several quizzes and needs every one passed for the certificate', async () => {
    const { id, organizer, learner } = await classroom();
    const base = `/api/v1/certificates/workshops/${id}`;
    for (const title of ['Quiz one', 'Quiz two']) {
      await request(app)
        .post(`${base}/quizzes`)
        .set(auth(organizer.token))
        .send(quizBody(title))
        .expect(201);
    }
    const list = await request(app).get(`${base}/quizzes`).set(auth(learner.token)).expect(200);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items[0].questions[0].correctOption).toBeUndefined();

    await request(app)
      .post(`/api/v1/certificates/quizzes/${list.body.items[0].id}/submit`)
      .set(auth(learner.token))
      .send({ answers: [0] })
      .expect(201);
    const result = await request(app).post(`${base}/evaluate`).set(auth(learner.token)).expect(200);
    expect(result.body.quizPassed).toBe(false);
  });

  it('removes the old one-quiz-per-workshop index from existing databases', async () => {
    await QuizModel.collection.dropIndexes();
    await QuizModel.collection.createIndex({ workshopId: 1 }, { unique: true });
    await dropLegacyQuizIndex();
    const index = (await QuizModel.collection.indexes()).find((i) => i.name === 'workshopId_1');
    expect(index?.unique).toBeFalsy();
  });
});

describe('Lessons and learning paths', () => {
  it('tracks progress and keeps it when the organizer edits the outline', async () => {
    const { id, organizer, learner, outsider } = await classroom();
    const url = `/api/v1/courses/workshops/${id}/outline`;
    const outline = await request(app)
      .put(url)
      .set(auth(organizer.token))
      .send({ modules: [{ title: 'Basics', lessons: [{ title: 'Leaf' }, { title: 'Stylus' }] }] })
      .expect(200);
    await request(app).get(url).set(auth(outsider.token)).expect(403);

    const [module] = outline.body.modules;
    const lesson = module.lessons[0].id as string;
    const progress = await request(app)
      .post(`/api/v1/courses/workshops/${id}/lessons/${lesson}/progress`)
      .set(auth(learner.token))
      .send({ completed: true })
      .expect(200);
    expect(progress.body.percent).toBe(50);

    await request(app)
      .put(url)
      .set(auth(organizer.token))
      .send({
        modules: [
          { id: module.id, title: 'Basics renamed', lessons: [{ id: lesson, title: 'Leaf' }] },
        ],
      })
      .expect(200);
    const resume = await request(app)
      .get('/api/v1/courses/continue')
      .set(auth(learner.token))
      .expect(200);
    expect(resume.body.items[0].percent).toBe(100);

    await request(app)
      .post('/api/v1/courses/paths')
      .set(auth(organizer.token))
      .send({ title: 'Scribe path', workshopIds: [id] })
      .expect(201);
    const paths = await request(app).get('/api/v1/courses/paths').expect(200);
    expect(paths.body.items[0].steps).toHaveLength(1);
  });
});

describe('AI limits and models', () => {
  it('gives demo accounts 20 messages a day and real accounts more', async () => {
    const demo = await registerUser('demo@kalvivaayil.local');
    const real = await registerUser('real@kv.edu');
    for (let i = 0; i < 20; i += 1) await consumeDailyQuota(kv, demo.id);
    await expect(consumeDailyQuota(kv, demo.id)).rejects.toMatchObject({ status: 429 });
    const quota = await request(app).get('/api/v1/ai/quota').set(auth(real.token)).expect(200);
    expect(quota.body.limit).toBe(200);
  });

  it('tries verified models first and failing ones last', () => {
    const ranked = rankModels([
      { provider: 'gemini' as const, id: 'gemini-old-pro', status: 'failing' },
      { provider: 'gemini' as const, id: 'gemini-new-pro' },
      { provider: 'gemini' as const, id: 'gemini-flash-latest' },
      { provider: 'gemini' as const, id: 'gemini-x-pro', status: 'working' },
    ]);
    expect(ranked.map((m) => m.id)).toEqual([
      'gemini-x-pro',
      'gemini-flash-latest',
      'gemini-new-pro',
      'gemini-old-pro',
    ]);
  });
});

describe('Admin panels', () => {
  it('does not start scheduled cleanup when STORAGE_AUTO_CLEANUP is unset or false', () => {
    const unset = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const disabled = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      STORAGE_AUTO_CLEANUP: 'false',
    });
    const enabled = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      STORAGE_AUTO_CLEANUP: 'true',
    });
    expect(unset.STORAGE_AUTO_CLEANUP).toBe('false');
    expect(shouldStartStorageCleanup(unset, true)).toBe(false);
    expect(shouldStartStorageCleanup(disabled, true)).toBe(false);
    expect(shouldStartStorageCleanup(enabled, false)).toBe(false);
    expect(shouldStartStorageCleanup(enabled, true)).toBe(true);
  });

  it('default orphan cleanup preserves active materials, submissions, and avatars', async () => {
    const { id, organizer, learner } = await classroom();
    const old = new Date(Date.now() - 40 * 86_400_000);
    const stored = (publicId: string, createdAt: Date) =>
      ({ publicId, resourceType: 'raw', bytes: 10, createdAt }) as const;

    const activeResource = `workshops/${id}/resources/active.pdf`;
    const activeSubmission = `workshops/${id}/submissions/sub.pdf`;
    const activeAvatar = `avatars/${learner.id}/photo.png`;
    const orphanResource = `workshops/${id}/resources/orphan.pdf`;
    const orphanAvatar = `avatars/${learner.id}/stale.png`;
    storage.files = [
      stored(activeResource, old),
      stored(activeSubmission, old),
      stored(activeAvatar, old),
      stored(orphanResource, old),
      stored(orphanAvatar, old),
      stored('other-project/old.pdf', old),
    ];

    await ResourceModel.create({
      orgId: new mongoose.Types.ObjectId(),
      workshopId: id,
      type: 'pdf',
      title: 'Active notes',
      filePublicId: activeResource,
      uploadedBy: organizer.id,
    });
    await AssignmentSubmissionModel.create({
      assignmentId: new mongoose.Types.ObjectId(),
      workshopId: id,
      userId: learner.id,
      filePublicId: activeSubmission,
    });
    await UserModel.findByIdAndUpdate(learner.id, { $set: { avatarPublicId: activeAvatar } });

    const preview = await cleanupStorage(storage, { dryRun: true });
    expect(preview).toMatchObject({ mode: 'orphans', scanned: 5, expired: 2, deleted: 0 });

    const run = await cleanupStorage(storage, { dryRun: false });
    expect(run).toMatchObject({ mode: 'orphans', deleted: 2, failed: 0 });
    const remaining = storage.files.map((f) => f.publicId);
    expect(remaining).toContain(activeResource);
    expect(remaining).toContain(activeSubmission);
    expect(remaining).toContain(activeAvatar);
    expect(remaining).toContain('other-project/old.pdf');
    expect(remaining).not.toContain(orphanResource);
    expect(remaining).not.toContain(orphanAvatar);
    expect((await ResourceModel.findOne({ filePublicId: activeResource }))?.deletedAt).toBeNull();
  });

  it('explicit expired mode deletes only app files older than 30 days and clears their references', async () => {
    const { id, organizer } = await classroom();
    const old = new Date(Date.now() - 40 * 86_400_000);
    const stored = (publicId: string, createdAt: Date) =>
      ({ publicId, resourceType: 'raw', bytes: 10, createdAt }) as const;
    storage.files = [
      stored(`workshops/${id}/resources/old.pdf`, old),
      stored(`workshops/${id}/resources/new.pdf`, new Date()),
      stored('other-project/old.pdf', old),
    ];
    await ResourceModel.create({
      orgId: new mongoose.Types.ObjectId(),
      workshopId: id,
      type: 'pdf',
      title: 'Old notes',
      filePublicId: `workshops/${id}/resources/old.pdf`,
      uploadedBy: organizer.id,
    });

    const preview = await cleanupStorage(storage, { dryRun: true, mode: 'expired' });
    expect(preview).toMatchObject({ mode: 'expired', scanned: 2, expired: 1, deleted: 0 });
    const run = await cleanupStorage(storage, { dryRun: false, mode: 'expired' });
    expect(run).toMatchObject({ mode: 'expired', deleted: 1 });
    expect(storage.files.map((f) => f.publicId)).toContain('other-project/old.pdf');
    expect((await ResourceModel.findOne())?.deletedAt).toBeTruthy();
  });

  it('shows health and summary to admins only', async () => {
    const admin = await registerUser('boss@kv.edu', 'admin');
    const someone = await registerUser('someone@kv.edu');
    await request(app).get('/api/v1/system/health').set(auth(someone.token)).expect(403);
    const health = await request(app)
      .get('/api/v1/system/health')
      .set(auth(admin.token))
      .expect(200);
    expect(health.body.services.map((s: { id: string }) => s.id)).toContain('gemini');
    const summary = await request(app)
      .get('/api/v1/system/summary')
      .set(auth(admin.token))
      .expect(200);
    expect(summary.body.newUsers).toBe(2);
  });
});

describe('Document text', () => {
  it('ignores files that are neither PDF nor Word', async () => {
    expect(await documentText(Buffer.from('plain text'))).toBe('');
  });
});
