import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api.js';
import { formatDateTime, safeHttpUrl } from '../../lib/format.js';

interface AssignmentRow {
  _id: string;
  title: string;
  description: string;
  dueDate: string | null;
  maxScore: number;
}

interface SubmissionRow {
  _id: string;
  userId: { _id: string; name?: string; email?: string } | string;
  content: string;
  fileName?: string;
  downloadUrl?: string | null;
  score: number | null;
  feedback: string;
  submittedAt: string;
}

function SubmissionGrader({ assignment }: { assignment: AssignmentRow }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, { score: string; feedback: string }>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submissions = useQuery({
    queryKey: ['assignment-submissions', assignment._id],
    queryFn: () =>
      apiFetch<{ items: SubmissionRow[] }>(
        `/api/v1/learning/assignments/${assignment._id}/submissions`,
      ),
  });

  const gradeMutation = useMutation({
    mutationFn: (input: { userId: string; score: number; feedback: string }) =>
      apiFetch(`/api/v1/learning/assignments/${assignment._id}/grade`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      setError(null);
      setNotice(t('assignment.manage.graded'));
      void qc.invalidateQueries({ queryKey: ['assignment-submissions', assignment._id] });
    },
    onError: (err) => {
      setNotice(null);
      setError(err instanceof Error ? err.message : t('common.error'));
    },
  });

  const items = submissions.data?.items ?? [];

  if (submissions.isLoading) {
    return <p className="kv-muted">{t('common.loading')}</p>;
  }
  if (items.length === 0) {
    return <p className="kv-muted">{t('assignment.manage.noSubmissions')}</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.65rem' }}>
      {items.map((sub) => {
        const userId = typeof sub.userId === 'string' ? sub.userId : sub.userId._id;
        const userLabel =
          typeof sub.userId === 'string'
            ? sub.userId
            : `${sub.userId.name ?? ''} (${sub.userId.email ?? ''})`.trim();
        const draft = drafts[userId] ?? {
          score: sub.score !== null ? String(sub.score) : '',
          feedback: sub.feedback ?? '',
        };
        const fileUrl = safeHttpUrl(sub.downloadUrl ?? undefined);

        return (
          <div
            key={sub._id}
            style={{
              border: '1px solid var(--kv-line)',
              background: 'var(--kv-surface)',
              padding: '0.75rem',
            }}
          >
            <strong>{userLabel}</strong>
            <div className="kv-muted" style={{ fontSize: '0.85rem' }}>
              {formatDateTime(sub.submittedAt, i18n.language)}
            </div>
            {sub.content && (
              <p style={{ whiteSpace: 'pre-wrap', margin: '0.4rem 0' }}>{sub.content}</p>
            )}
            {fileUrl && (
              <a
                href={fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="kv-btn kv-btn-secondary"
                style={{ minHeight: 34, padding: '0 0.65rem', marginBottom: '0.5rem' }}
              >
                {sub.fileName || t('assignment.manage.openFile')}
              </a>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.4rem' }}>
              <input
                className="kv-input"
                type="number"
                min={0}
                max={assignment.maxScore}
                style={{ width: 100, minHeight: 38 }}
                placeholder={`${t('assignment.manage.score')} / ${assignment.maxScore}`}
                aria-label={t('assignment.manage.score')}
                value={draft.score}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [userId]: { ...draft, score: e.target.value },
                  }))
                }
              />
              <input
                className="kv-input"
                style={{ flex: '1 1 200px', minHeight: 38 }}
                placeholder={t('assignment.manage.feedback')}
                aria-label={t('assignment.manage.feedback')}
                value={draft.feedback}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [userId]: { ...draft, feedback: e.target.value },
                  }))
                }
              />
              <button
                type="button"
                className="kv-btn kv-btn-primary"
                style={{ minHeight: 38, padding: '0 0.85rem' }}
                disabled={gradeMutation.isPending || draft.score === ''}
                onClick={() =>
                  gradeMutation.mutate({
                    userId,
                    score: Number(draft.score),
                    feedback: draft.feedback,
                  })
                }
              >
                {t('assignment.manage.saveGrade')}
              </button>
            </div>
          </div>
        );
      })}
      {error && (
        <p className="kv-tag kv-tag-mark" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="kv-tag" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

export function AssignmentsManagerPanel({ workshopId }: { workshopId: string }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [maxScore, setMaxScore] = useState(100);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const assignments = useQuery({
    queryKey: ['assignments', workshopId],
    queryFn: () =>
      apiFetch<{ items: AssignmentRow[] }>(`/api/v1/learning/workshops/${workshopId}/assignments`),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<AssignmentRow>(`/api/v1/learning/workshops/${workshopId}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          maxScore: Number(maxScore),
          ...(dueDate ? { dueDate: new Date(dueDate).toISOString() } : {}),
        }),
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setDueDate('');
      setMaxScore(100);
      setError(null);
      setNotice(t('assignment.manage.created'));
      void qc.invalidateQueries({ queryKey: ['assignments', workshopId] });
    },
    onError: (err) => {
      setNotice(null);
      setError(err instanceof Error ? err.message : t('common.error'));
    },
  });

  const refresh = () => void qc.invalidateQueries({ queryKey: ['assignments', workshopId] });
  const fail = (err: unknown) => {
    setNotice(null);
    setError(err instanceof Error ? err.message : t('common.error'));
  };

  const updateMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/learning/assignments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title,
          description,
          maxScore: Number(maxScore),
          dueDate: dueDate ? new Date(dueDate).toISOString() : null,
        }),
      }),
    onSuccess: () => {
      stopEditing();
      setError(null);
      setNotice(t('assignment.manage.updated'));
      refresh();
    },
    onError: fail,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/learning/assignments/${id}`, { method: 'DELETE' }),
    onSuccess: (_res, id) => {
      if (editingId === id) stopEditing();
      refresh();
    },
    onError: fail,
  });

  const stopEditing = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setDueDate('');
    setMaxScore(100);
  };

  const startEditing = (a: AssignmentRow) => {
    setEditingId(a._id);
    setTitle(a.title);
    setDescription(a.description);
    // datetime-local wants local time without a zone.
    const due = a.dueDate ? new Date(a.dueDate) : null;
    setDueDate(
      due
        ? new Date(due.getTime() - due.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
        : '',
    );
    setMaxScore(a.maxScore);
    formRef.current?.scrollIntoView({ block: 'start' });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (editingId) updateMutation.mutate(editingId);
    else createMutation.mutate();
  };

  return (
    <section
      style={{
        marginTop: '1.5rem',
        paddingTop: '1.25rem',
        borderTop: '1px solid var(--kv-line)',
      }}
    >
      <h3>{t('assignment.manage.title')}</h3>

      <form
        ref={formRef}
        onSubmit={onSubmit}
        style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}
      >
        <input
          className="kv-input"
          placeholder={t('assignment.manage.name')}
          required
          minLength={2}
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className="kv-input"
          rows={2}
          maxLength={2000}
          placeholder={t('assignment.manage.description')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <label style={{ flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
              {t('assignment.manage.dueDate')}
            </span>
            <input
              className="kv-input"
              type="datetime-local"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </label>
          <label style={{ flex: '1 1 120px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
              {t('assignment.manage.maxScore')}
            </span>
            <input
              className="kv-input"
              type="number"
              min={1}
              max={1000}
              value={maxScore}
              onChange={(e) => setMaxScore(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="kv-row">
          <button
            type="submit"
            className="kv-btn kv-btn-primary"
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {editingId ? t('common.save') : t('assignment.manage.create')}
          </button>
          {editingId && (
            <button type="button" className="kv-btn kv-btn-secondary" onClick={stopEditing}>
              {t('common.cancel')}
            </button>
          )}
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

      {(assignments.data?.items ?? []).length === 0 ? (
        <p className="kv-muted" style={{ marginTop: '0.85rem' }}>
          {t('assignment.manage.empty')}
        </p>
      ) : (
        <div className="cord-list" style={{ marginTop: '1rem' }}>
          {assignments.data?.items.map((a) => (
            <div key={a._id} className="cord-item">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <strong>{a.title}</strong>
                  <div className="kv-muted" style={{ fontSize: '0.85rem' }}>
                    {t('assignment.manage.maxScore')}: {a.maxScore}
                    {a.dueDate ? ` | ${formatDateTime(a.dueDate, i18n.language)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="kv-btn kv-btn-secondary"
                  style={{ minHeight: 36, padding: '0 0.75rem' }}
                  aria-expanded={expandedId === a._id}
                  onClick={() => setExpandedId((cur) => (cur === a._id ? null : a._id))}
                >
                  {t('assignment.manage.viewSubmissions')}
                </button>
                <button
                  type="button"
                  className="kv-btn kv-btn-secondary"
                  style={{ minHeight: 36, padding: '0 0.75rem' }}
                  onClick={() => startEditing(a)}
                >
                  {t('courses.edit')}
                </button>
                <button
                  type="button"
                  className="kv-btn kv-btn-mark"
                  style={{ minHeight: 36, padding: '0 0.75rem' }}
                  disabled={deleteMutation.isPending}
                  onClick={() => {
                    if (window.confirm(t('common.confirmDelete'))) deleteMutation.mutate(a._id);
                  }}
                >
                  {t('community.delete')}
                </button>
              </div>
              {expandedId === a._id && <SubmissionGrader assignment={a} />}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
