import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api.js';
import {
  buildQuizPayload,
  createBlankQuestion,
  type EditableQuizQuestion,
} from '../../lib/slice1.js';

interface SavedQuiz {
  id: string;
  title: string;
  passingScore: number;
  maxAttempts: number;
  questions: Array<{
    question: string;
    options: string[];
    correctOption: number;
    explanation?: string;
    points: number;
  }>;
}

/** All quizzes of a workshop: pick one to edit, add another, or delete one. */
export function QuizBuilderPanel({ workshopId }: { workshopId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['quizzes', workshopId],
    queryFn: () =>
      apiFetch<{ items: SavedQuiz[] }>(`/api/v1/certificates/workshops/${workshopId}/quizzes`),
  });
  const reload = () => qc.invalidateQueries({ queryKey: ['quizzes', workshopId] });
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/certificates/quizzes/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSelected(null);
      void reload();
    },
  });
  if (!list.data) return null;
  const current = list.data.items.find((q) => q.id === selected) ?? null;

  return (
    <section style={{ marginTop: '1.5rem' }}>
      <h3>{t('quiz.builder.title')}</h3>
      <div className="kv-row">
        {list.data.items.map((q) => (
          <button
            key={q.id}
            type="button"
            className={`kv-btn ${selected === q.id ? 'kv-btn-primary' : 'kv-btn-secondary'}`}
            onClick={() => setSelected(q.id)}
          >
            {q.title}
          </button>
        ))}
        <button
          type="button"
          className={`kv-btn ${selected === null ? 'kv-btn-primary' : 'kv-btn-secondary'}`}
          onClick={() => setSelected(null)}
        >
          + {t('quiz.builder.new')}
        </button>
        {current && (
          <button
            type="button"
            className="kv-btn kv-btn-mark"
            onClick={() => window.confirm(t('common.confirmDelete')) && remove.mutate(current.id)}
          >
            {t('community.delete')}
          </button>
        )}
      </div>
      <QuizEditor
        key={current?.id ?? `new-${list.data.items.length}`}
        workshopId={workshopId}
        existing={current}
        onSaved={(id) => {
          void reload();
          setSelected(id);
        }}
      />
    </section>
  );
}

function QuizEditor({
  workshopId,
  existing,
  onSaved,
}: {
  workshopId: string;
  existing: SavedQuiz | null;
  onSaved: (id: string) => void;
}) {
  const { t } = useTranslation();

  const [title, setTitle] = useState(existing?.title ?? '');
  const [passingScore, setPassingScore] = useState(existing?.passingScore ?? 60);
  const [maxAttempts, setMaxAttempts] = useState(existing?.maxAttempts ?? 3);
  const [questions, setQuestions] = useState<EditableQuizQuestion[]>(() =>
    existing?.questions.length
      ? existing.questions.map((q) => ({
          question: q.question,
          options: [...q.options],
          correctOption: q.correctOption,
          explanation: q.explanation ?? '',
          points: q.points ?? 1,
        }))
      : [createBlankQuestion()],
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: (payload: ReturnType<typeof buildQuizPayload> & { ok: true }) =>
      apiFetch<{ id: string }>(
        existing
          ? `/api/v1/certificates/quizzes/${existing.id}`
          : `/api/v1/certificates/workshops/${workshopId}/quizzes`,
        { method: existing ? 'PUT' : 'POST', body: JSON.stringify(payload.data) },
      ),
    onSuccess: (saved) => {
      setError(null);
      setNotice(t('quiz.builder.saved'));
      onSaved(saved.id);
    },
    onError: (err) => {
      setNotice(null);
      setError(err instanceof Error ? err.message : t('common.error'));
    },
  });

  const updateQuestion = (index: number, patch: Partial<EditableQuizQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };

  const updateOption = (qi: number, oi: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qi) return q;
        const nextOptions = q.options.map((opt, j) => (j === oi ? value : opt));
        return { ...q, options: nextOptions };
      }),
    );
  };

  const addOption = (qi: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qi || q.options.length >= 6) return q;
        return { ...q, options: [...q.options, ''] };
      }),
    );
  };

  const removeOption = (qi: number, oi: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qi || q.options.length <= 2) return q;
        const nextOptions = q.options.filter((_, j) => j !== oi);
        const nextCorrect =
          q.correctOption >= nextOptions.length
            ? nextOptions.length - 1
            : q.correctOption > oi
              ? q.correctOption - 1
              : q.correctOption;
        return { ...q, options: nextOptions, correctOption: Math.max(0, nextCorrect) };
      }),
    );
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const result = buildQuizPayload({ title, passingScore, maxAttempts, questions });
    if (!result.ok) {
      setError(t('quiz.builder.validationError'));
      return;
    }
    setError(null);
    saveMutation.mutate(result);
  };

  return (
    <section style={{ marginTop: '1rem' }}>
      <p className="kv-muted" style={{ marginTop: 0 }}>
        {t('quiz.builder.subtitle')}
      </p>

      <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <div>
          <label
            htmlFor="qb-title"
            style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}
          >
            {t('quiz.builder.quizTitle')}
          </label>
          <input
            id="qb-title"
            className="kv-input"
            required
            minLength={2}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600 }}>{t('quiz.builder.passingScore')}</span>
            <input
              className="kv-input"
              type="number"
              min={0}
              max={100}
              value={passingScore}
              onChange={(e) => setPassingScore(Number(e.target.value))}
            />
          </label>
          <label style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600 }}>{t('quiz.builder.maxAttempts')}</span>
            <input
              className="kv-input"
              type="number"
              min={1}
              max={10}
              value={maxAttempts}
              onChange={(e) => setMaxAttempts(Number(e.target.value))}
            />
          </label>
        </div>

        {questions.map((q, qi) => (
          <fieldset
            key={qi}
            style={{
              border: '1px solid var(--kv-line)',
              background: 'var(--kv-surface)',
              padding: '0.9rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem',
            }}
          >
            <legend style={{ fontWeight: 600, padding: '0 0.35rem' }}>
              {t('quiz.builder.question', { number: qi + 1 })}
            </legend>

            <input
              className="kv-input"
              placeholder={t('quiz.builder.questionPlaceholder')}
              aria-label={t('quiz.builder.question', { number: qi + 1 })}
              required
              minLength={2}
              value={q.question}
              onChange={(e) => updateQuestion(qi, { question: e.target.value })}
            />

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {q.options.map((opt, oi) => (
                <div
                  key={oi}
                  style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}
                >
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      fontSize: '0.9rem',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name={`qb-correct-${qi}`}
                      checked={q.correctOption === oi}
                      onChange={() => updateQuestion(qi, { correctOption: oi })}
                      aria-label={t('quiz.builder.correctOption')}
                    />
                  </label>
                  <input
                    className="kv-input"
                    style={{ flex: '1 1 200px' }}
                    placeholder={t('quiz.builder.option', { number: oi + 1 })}
                    required
                    value={opt}
                    onChange={(e) => updateOption(qi, oi, e.target.value)}
                  />
                  {q.options.length > 2 && (
                    <button
                      type="button"
                      className="kv-btn kv-btn-secondary"
                      style={{ minHeight: 38, padding: '0 0.7rem' }}
                      onClick={() => removeOption(qi, oi)}
                    >
                      {t('quiz.builder.removeOption')}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {q.options.length < 6 && (
                <button
                  type="button"
                  className="kv-btn kv-btn-secondary"
                  style={{ minHeight: 38, padding: '0 0.75rem' }}
                  onClick={() => addOption(qi)}
                >
                  {t('quiz.builder.addOption')}
                </button>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.9rem' }}>{t('quiz.builder.points')}</span>
                <input
                  className="kv-input"
                  type="number"
                  min={1}
                  style={{ width: 84, minHeight: 38 }}
                  value={q.points}
                  onChange={(e) =>
                    updateQuestion(qi, { points: Math.max(1, Number(e.target.value)) })
                  }
                />
              </label>
              {questions.length > 1 && (
                <button
                  type="button"
                  className="kv-btn kv-btn-mark"
                  style={{ minHeight: 38, padding: '0 0.75rem' }}
                  onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== qi))}
                >
                  {t('quiz.builder.removeQuestion')}
                </button>
              )}
            </div>

            <input
              className="kv-input"
              placeholder={t('quiz.builder.explanation')}
              value={q.explanation}
              onChange={(e) => updateQuestion(qi, { explanation: e.target.value })}
            />
          </fieldset>
        ))}

        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            onClick={() => setQuestions((prev) => [...prev, createBlankQuestion()])}
          >
            {t('quiz.builder.addQuestion')}
          </button>
          <button type="submit" className="kv-btn kv-btn-primary" disabled={saveMutation.isPending}>
            {t('quiz.builder.save')}
          </button>
        </div>
      </form>

      {error && (
        <p className="kv-tag kv-tag-mark" role="alert" style={{ marginTop: '0.65rem' }}>
          {error}
        </p>
      )}
      {notice && (
        <p className="kv-tag" role="status" style={{ marginTop: '0.65rem' }}>
          {notice}
        </p>
      )}
    </section>
  );
}
