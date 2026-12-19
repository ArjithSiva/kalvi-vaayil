import { CreateQuizSchema, type CreateQuizInput, type UserPublic } from '@kalvi/contracts';

export interface EditableQuizQuestion {
  question: string;
  options: string[];
  correctOption: number;
  explanation: string;
  points: number;
}

export interface EditableQuiz {
  title: string;
  passingScore: number;
  maxAttempts: number;
  questions: EditableQuizQuestion[];
}

export function createBlankQuestion(): EditableQuizQuestion {
  return {
    question: '',
    options: ['', ''],
    correctOption: 0,
    explanation: '',
    points: 1,
  };
}

/**
 * Normalizes and validates organizer quiz builder input against the shared
 * `CreateQuizSchema` contract (including `correctOption < options.length`).
 */
export function buildQuizPayload(
  draft: EditableQuiz,
): { ok: true; data: CreateQuizInput } | { ok: false; message: string } {
  const cleaned: EditableQuiz = {
    title: draft.title.trim(),
    passingScore: Number(draft.passingScore),
    maxAttempts: Number(draft.maxAttempts),
    questions: draft.questions.map((q) => {
      const options = q.options.map((opt) => opt.trim());
      const boundedCorrect =
        options.length > 0 ? Math.min(Math.max(0, q.correctOption), options.length - 1) : 0;
      return {
        question: q.question.trim(),
        options,
        correctOption: q.correctOption === boundedCorrect ? q.correctOption : boundedCorrect,
        explanation: q.explanation.trim(),
        points: Number(q.points) || 1,
      };
    }),
  };

  const parsed = CreateQuizSchema.safeParse(cleaned);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid quiz' };
  }
  return { ok: true, data: parsed.data };
}

/**
 * True when an authenticated user must be redirected/locked onto `/change-password`.
 */
export function shouldForcePasswordChange(
  user: Pick<UserPublic, 'mustChangePassword'> | null | undefined,
  pathname: string,
): boolean {
  if (!user?.mustChangePassword) return false;
  return pathname !== '/change-password';
}
