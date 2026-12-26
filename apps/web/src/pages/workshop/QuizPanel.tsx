import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api.js';

interface QuizView {
  id: string;
  title: string;
  passingScore: number;
  maxAttempts: number;
  questions: Array<{ question: string; options: string[]; points: number }>;
  attemptsUsed?: number;
  bestScore?: number | null;
  passed?: boolean;
}

interface QuizResult {
  scorePercent: number;
  passed: boolean;
  attemptsRemaining: number;
}

export function QuizPanel({ workshopId }: { workshopId: string }) {
  const { t } = useTranslation();
  const list = useQuery({
    queryKey: ['quizzes', workshopId],
    queryFn: () =>
      apiFetch<{ canManage: boolean; items: QuizView[] }>(
        `/api/v1/certificates/workshops/${workshopId}/quizzes`,
      ),
    retry: false,
  });
  // Visitors who have not registered get a 403 and simply see no quiz section.
  if (!list.data) return null;
  return (
    <>
      {list.data.items.length === 0 ? (
        <section>
          <h2>{t('quiz.title')}</h2>
          <p className="kv-muted">{t('quiz.none')}</p>
        </section>
      ) : (
        list.data.items.map((quiz) => (
          <QuizCard
            key={quiz.id}
            workshopId={workshopId}
            quiz={quiz}
            preview={list.data.canManage}
          />
        ))
      )}
    </>
  );
}

function QuizCard({
  workshopId,
  quiz,
  preview,
}: {
  workshopId: string;
  quiz: QuizView;
  preview: boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: (values: number[]) =>
      apiFetch<QuizResult>(`/api/v1/certificates/quizzes/${quiz.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers: values }),
      }),
    onSuccess: (res) => {
      setResult(res);
      setError(null);
      void qc.invalidateQueries({ queryKey: ['certificates', 'me'] });
      void qc.invalidateQueries({ queryKey: ['quizzes', workshopId] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('common.error')),
  });

  const { questions } = quiz;
  const allAnswered = questions.every((_, i) => answers[i] !== undefined);

  const onSubmit = () => {
    if (!allAnswered) {
      setError(t('quiz.answerAll'));
      return;
    }
    submit.mutate(questions.map((_, i) => answers[i] ?? 0));
  };

  return (
    <section>
      <h2>{quiz.title || t('quiz.title')}</h2>
      <p className="kv-muted">
        {t('quiz.passMark', { score: quiz.passingScore })} ·{' '}
        {t('quiz.attempts', { count: quiz.maxAttempts })}
        {quiz.bestScore != null && ` · ${t('quiz.best', { score: quiz.bestScore })}`}
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {questions.map((q, qi) => (
          <fieldset
            key={qi}
            style={{ border: '1px solid var(--kv-line)', padding: '0.75rem 1rem' }}
          >
            <legend style={{ fontWeight: 600 }}>
              {qi + 1}. {q.question}{' '}
              <span className="kv-muted">({t('quiz.points', { count: q.points })})</span>
            </legend>
            {q.options.map((option, oi) => (
              <label
                key={oi}
                style={{
                  display: 'flex',
                  gap: '0.5rem',
                  alignItems: 'center',
                  padding: '0.25rem 0',
                }}
              >
                <input
                  type="radio"
                  name={`q-${quiz.id}-${qi}`}
                  checked={answers[qi] === oi}
                  onChange={() => setAnswers((prev) => ({ ...prev, [qi]: oi }))}
                />
                {option}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <button
        type="button"
        className="kv-btn kv-btn-primary"
        style={{ marginTop: '1rem' }}
        disabled={submit.isPending || preview}
        onClick={onSubmit}
      >
        {t('quiz.submit')}
      </button>
      {error && (
        <p className="kv-tag kv-tag-mark" role="alert" style={{ marginTop: '0.75rem' }}>
          {error}
        </p>
      )}
      {result && (
        <p
          className={result.passed ? 'kv-tag' : 'kv-tag kv-tag-mark'}
          role="status"
          style={{ marginTop: '0.75rem' }}
        >
          {t('quiz.score', { score: result.scorePercent })}{' '}
          {result.passed ? t('quiz.passed') : t('quiz.failed')}
          {!result.passed && ` · ${t('quiz.attemptsLeft', { count: result.attemptsRemaining })}`}
        </p>
      )}
    </section>
  );
}
