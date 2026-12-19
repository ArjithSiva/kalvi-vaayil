import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError, apiFetch } from '../../lib/api.js';

interface QuizView {
  title: string;
  passingScore: number;
  maxAttempts: number;
  questions: Array<{ question: string; options: string[]; points: number }>;
}

interface QuizResult {
  scorePercent: number;
  passed: boolean;
  attemptsRemaining: number;
}

export function QuizPanel({ workshopId }: { workshopId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const quiz = useQuery({
    queryKey: ['quiz', workshopId],
    queryFn: () => apiFetch<QuizView>(`/api/v1/certificates/workshops/${workshopId}/quiz`),
    retry: false,
  });

  const submit = useMutation({
    mutationFn: (list: number[]) =>
      apiFetch<QuizResult>(`/api/v1/certificates/workshops/${workshopId}/quiz/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers: list }),
      }),
    onSuccess: (res) => {
      setResult(res);
      setError(null);
      void qc.invalidateQueries({ queryKey: ['certificates', 'me'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('common.error')),
  });

  if (quiz.isLoading) return null;
  if (quiz.error instanceof ApiError && quiz.error.status === 404) {
    return (
      <section>
        <h2>{t('quiz.title')}</h2>
        <p className="kv-muted">{t('quiz.none')}</p>
      </section>
    );
  }
  if (!quiz.data) return null;

  const { questions } = quiz.data;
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
      <h2>{quiz.data.title || t('quiz.title')}</h2>
      <p className="kv-muted">
        {t('quiz.passMark', { score: quiz.data.passingScore })} ·{' '}
        {t('quiz.attempts', { count: quiz.data.maxAttempts })}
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
                  name={`q-${qi}`}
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
        disabled={submit.isPending}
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
