import crypto from 'node:crypto';
import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface CounterDoc {
  _id: string;
  seq: number;
}

const counterSchema = new Schema<CounterDoc>({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

export const CounterModel: Model<CounterDoc> =
  mongoose.models.Counter ?? mongoose.model<CounterDoc>('Counter', counterSchema);

export async function nextCertificateNumber(
  orgKey: string,
  year = new Date().getFullYear(),
): Promise<string> {
  const id = `cert:${orgKey}:${year}`;
  const doc = await CounterModel.findOneAndUpdate(
    { _id: id },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return `KV-${year}-${String(doc.seq).padStart(6, '0')}`;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctOption: number;
  explanation?: string;
  points: number;
}

export interface QuizDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId;
  title: string;
  passingScore: number;
  maxAttempts: number;
  questions: QuizQuestion[];
  deletedAt: Date | null;
}

const quizSchema = new Schema<QuizDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true, index: true },
    title: { type: String, required: true, trim: true },
    passingScore: { type: Number, default: 60, min: 0, max: 100 },
    maxAttempts: { type: Number, default: 3, min: 1 },
    questions: [
      {
        question: { type: String, required: true },
        options: [{ type: String, required: true }],
        correctOption: { type: Number, required: true },
        explanation: { type: String, default: '' },
        points: { type: Number, default: 1 },
      },
    ],
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

export const QuizModel: Model<QuizDoc> =
  mongoose.models.Quiz ?? mongoose.model<QuizDoc>('Quiz', quizSchema);

/** Databases created before multiple quizzes still carry the old one-per-workshop unique index. */
export async function dropLegacyQuizIndex(): Promise<void> {
  const indexes = await QuizModel.collection.indexes().catch(() => []);
  const legacy = indexes.find((i) => i.name === 'workshopId_1' && i.unique);
  if (legacy) {
    await QuizModel.collection.dropIndex('workshopId_1');
    await QuizModel.createIndexes();
  }
}

export interface QuizAttemptDoc {
  quizId: Types.ObjectId;
  workshopId: Types.ObjectId;
  userId: Types.ObjectId;
  answers: number[];
  scorePercent: number;
  passed: boolean;
  submittedAt: Date;
}

const quizAttemptSchema = new Schema<QuizAttemptDoc>(
  {
    quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true, index: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    answers: [{ type: Number }],
    scorePercent: { type: Number, required: true },
    passed: { type: Boolean, required: true },
    submittedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, versionKey: 'v' },
);

quizAttemptSchema.index({ workshopId: 1, userId: 1 });
quizAttemptSchema.index({ quizId: 1, userId: 1, scorePercent: -1 });

export const QuizAttemptModel: Model<QuizAttemptDoc> =
  mongoose.models.QuizAttempt ?? mongoose.model<QuizAttemptDoc>('QuizAttempt', quizAttemptSchema);

export interface CertificateDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  workshopId: Types.ObjectId;
  userId: Types.ObjectId;
  certificateNumber: string;
  verificationId: string;
  status: 'issued' | 'revoked';
  attendancePercent: number;
  quizScore: number | null;
  pdfPublicId: string | null;
  issuedAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
}

const certificateSchema = new Schema<CertificateDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    certificateNumber: { type: String, required: true, unique: true },
    verificationId: { type: String, required: true, unique: true },
    status: { type: String, enum: ['issued', 'revoked'], default: 'issued' },
    attendancePercent: { type: Number, required: true },
    quizScore: { type: Number, default: null },
    pdfPublicId: { type: String, default: null },
    issuedAt: { type: Date, default: () => new Date() },
    revokedAt: { type: Date, default: null },
    revokeReason: { type: String, default: null },
  },
  { timestamps: true, versionKey: 'v' },
);

certificateSchema.index({ workshopId: 1, userId: 1 }, { unique: true });
certificateSchema.index({ userId: 1, issuedAt: -1 });

export const CertificateModel: Model<CertificateDoc> =
  mongoose.models.Certificate ?? mongoose.model<CertificateDoc>('Certificate', certificateSchema);

export interface CertificateEventDoc {
  certificateId: Types.ObjectId;
  action: 'issued' | 'regenerated' | 'revoked' | 'verified';
  actorId: Types.ObjectId | null;
  note: string;
}

const certificateEventSchema = new Schema<CertificateEventDoc>(
  {
    certificateId: { type: Schema.Types.ObjectId, ref: 'Certificate', required: true, index: true },
    action: {
      type: String,
      enum: ['issued', 'regenerated', 'revoked', 'verified'],
      required: true,
    },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, default: '' },
  },
  { timestamps: true, versionKey: 'v' },
);

export const CertificateEventModel: Model<CertificateEventDoc> =
  mongoose.models.CertificateEvent ??
  mongoose.model<CertificateEventDoc>('CertificateEvent', certificateEventSchema);

export function signVerificationId(verificationId: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(verificationId)
    .digest('base64url')
    .slice(0, 22);
}

export function verifySignature(verificationId: string, sig: string, secret: string): boolean {
  const expected = signVerificationId(verificationId, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
