import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api.js';

interface FeedbackSummary {
  averageRating: number;
  totalCount: number;
  distribution: Record<number, number>;
}

interface FeedbackDoc {
  workshopRating: number;
  organizerRating: number;
  workshopComment: string;
  organizerComment: string;
}

function RatingSelect({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <label
      htmlFor={id}
      style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: 4 }}
    >
      <span style={{ fontWeight: 600 }}>{label}</span>
      <select
        id={id}
        className="kv-input"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {[5, 4, 3, 2, 1].map((n) => (
          <option key={n} value={n}>
            {n} / 5
          </option>
        ))}
      </select>
    </label>
  );
}

export function FeedbackPanel({
  workshopId,
  canSubmit,
}: {
  workshopId: string;
  canSubmit: boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [workshopRating, setWorkshopRating] = useState(5);
  const [organizerRating, setOrganizerRating] = useState(5);
  const [workshopComment, setWorkshopComment] = useState('');
  const [organizerComment, setOrganizerComment] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const summary = useQuery({
    queryKey: ['feedback-summary', workshopId],
    queryFn: () =>
      apiFetch<FeedbackSummary>(`/api/v1/engagement/workshops/${workshopId}/feedback/summary`),
  });

  const mine = useQuery({
    queryKey: ['feedback-me', workshopId],
    queryFn: () =>
      apiFetch<{ feedback: FeedbackDoc | null }>(
        `/api/v1/engagement/workshops/${workshopId}/feedback/me`,
      ),
    enabled: canSubmit,
  });

  const submit = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/engagement/workshops/${workshopId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          workshopRating,
          organizerRating,
          workshopComment,
          organizerComment,
        }),
      }),
    onSuccess: () => {
      setError(null);
      setNotice(t('feedback.submitted'));
      void qc.invalidateQueries({ queryKey: ['feedback-summary', workshopId] });
      void qc.invalidateQueries({ queryKey: ['feedback-me', workshopId] });
    },
    onError: (err) => {
      setNotice(null);
      setError(err instanceof Error ? err.message : t('common.error'));
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit.mutate();
  };

  const existing = mine.data?.feedback ?? null;

  return (
    <section>
      <h2>{t('feedback.title')}</h2>

      {summary.data && summary.data.totalCount > 0 ? (
        <p className="kv-muted" style={{ marginTop: 0 }}>
          {t('feedback.summary.average', { avg: summary.data.averageRating })} ·{' '}
          {t('feedback.summary.count', { count: summary.data.totalCount })}
        </p>
      ) : (
        <p className="kv-muted" style={{ marginTop: 0 }}>
          {t('feedback.noFeedback')}
        </p>
      )}

      {canSubmit &&
        !mine.isLoading &&
        (existing ? (
          <div
            className="kv-hero-leaf"
            style={{ marginTop: '0.75rem', borderLeftColor: 'var(--kv-accent)' }}
          >
            <p style={{ margin: '0 0 0.5rem', fontWeight: 600 }}>
              {t('feedback.summary.alreadySubmitted')}
            </p>
            <p className="kv-muted" style={{ margin: '0.2rem 0' }}>
              {t('feedback.workshop')}: {existing.workshopRating} / 5
              {existing.workshopComment ? ` — ${existing.workshopComment}` : ''}
            </p>
            <p className="kv-muted" style={{ margin: '0.2rem 0' }}>
              {t('feedback.organizer')}: {existing.organizerRating} / 5
              {existing.organizerComment ? ` — ${existing.organizerComment}` : ''}
            </p>
          </div>
        ) : (
          <form
            onSubmit={onSubmit}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              marginTop: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <RatingSelect
                id={`fb-ws-${workshopId}`}
                label={t('feedback.workshop')}
                value={workshopRating}
                onChange={setWorkshopRating}
              />
              <RatingSelect
                id={`fb-org-${workshopId}`}
                label={t('feedback.organizer')}
                value={organizerRating}
                onChange={setOrganizerRating}
              />
            </div>

            <div>
              <label
                htmlFor={`fb-wsc-${workshopId}`}
                style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}
              >
                {t('feedback.workshopComment')}
              </label>
              <textarea
                id={`fb-wsc-${workshopId}`}
                className="kv-input"
                rows={2}
                maxLength={1000}
                value={workshopComment}
                onChange={(e) => setWorkshopComment(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor={`fb-orgc-${workshopId}`}
                style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}
              >
                {t('feedback.organizerComment')}
              </label>
              <textarea
                id={`fb-orgc-${workshopId}`}
                className="kv-input"
                rows={2}
                maxLength={1000}
                value={organizerComment}
                onChange={(e) => setOrganizerComment(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="kv-btn kv-btn-primary"
              style={{ alignSelf: 'flex-start' }}
              disabled={submit.isPending}
            >
              {t('feedback.submit')}
            </button>
          </form>
        ))}

      {error && (
        <p className="kv-tag kv-tag-mark" role="alert" style={{ marginTop: '0.6rem' }}>
          {error}
        </p>
      )}
      {notice && (
        <p className="kv-tag" role="status" style={{ marginTop: '0.6rem' }}>
          {notice}
        </p>
      )}
    </section>
  );
}
