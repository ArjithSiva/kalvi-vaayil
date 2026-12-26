import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ProgressBar, type Progress } from '../components/ContinueLearning.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';

interface Path {
  id: string;
  title: string;
  description: string;
  canManage: boolean;
  percent: number;
  steps: Progress[];
}

export function PathsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState('');
  const canCreate = user?.role === 'organizer' || user?.role === 'admin';

  const paths = useQuery({
    queryKey: ['courses', 'paths', user?.id],
    queryFn: () => apiFetch<{ items: Path[] }>('/api/v1/courses/paths'),
  });
  const workshops = useQuery({
    queryKey: ['workshops', 'for-paths'],
    queryFn: () =>
      apiFetch<{ items: Array<{ _id: string; title: string }> }>('/api/v1/workshops?limit=50'),
    enabled: canCreate,
  });
  const reload = () => qc.invalidateQueries({ queryKey: ['courses', 'paths'] });
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : t('common.error'));

  const create = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/courses/paths', {
        method: 'POST',
        body: JSON.stringify({ title, description, workshopIds: chosen }),
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setChosen([]);
      setError('');
      void reload();
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/courses/paths/${id}`, { method: 'DELETE' }),
    onSuccess: reload,
    onError: fail,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (chosen.length) create.mutate();
  };

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <h1>{t('paths.title')}</h1>
      <p className="kv-muted">{t('paths.subtitle')}</p>
      {error && (
        <p className="kv-tag kv-tag-mark" role="alert">
          {error}
        </p>
      )}
      {paths.isLoading ? (
        <Skeleton rows={4} />
      ) : !paths.data?.items.length ? (
        <p className="kv-muted">{t('paths.empty')}</p>
      ) : (
        <div className="kv-stack">
          {paths.data.items.map((p) => (
            <article key={p.id} className="kv-card kv-stack">
              <h2 style={{ margin: 0 }}>{p.title}</h2>
              {p.description && <p style={{ margin: 0 }}>{p.description}</p>}
              {user && (
                <>
                  <ProgressBar percent={p.percent} />
                  <span className="kv-muted">{p.percent}%</span>
                </>
              )}
              <ol>
                {p.steps.map((s) => (
                  <li key={s.workshopId}>
                    <Link to={`/workshops/${s.workshopId}`}>{s.title}</Link>
                    {user && s.total > 0 && <span className="kv-muted"> · {s.percent}%</span>}
                  </li>
                ))}
              </ol>
              {p.canManage && (
                <button
                  type="button"
                  className="kv-btn kv-btn-mark"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => window.confirm(t('common.confirmDelete')) && remove.mutate(p.id)}
                >
                  {t('community.delete')}
                </button>
              )}
            </article>
          ))}
        </div>
      )}

      {canCreate && (
        <form className="kv-card kv-stack" style={{ marginTop: '1.5rem' }} onSubmit={submit}>
          <h2>{t('paths.create')}</h2>
          <input
            className="kv-input"
            required
            minLength={2}
            aria-label={t('paths.name')}
            placeholder={t('paths.name')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            className="kv-input"
            rows={2}
            aria-label={t('paths.description')}
            placeholder={t('paths.description')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <span className="kv-muted">{t('paths.order')}</span>
          {workshops.data?.items.map((w) => (
            <label key={w._id} className="kv-row">
              <input
                type="checkbox"
                checked={chosen.includes(w._id)}
                onChange={(e) =>
                  setChosen((c) =>
                    e.target.checked ? [...c, w._id] : c.filter((id) => id !== w._id),
                  )
                }
              />
              {chosen.includes(w._id) && <strong>{chosen.indexOf(w._id) + 1}.</strong>}
              {w.title}
            </label>
          ))}
          <button
            type="submit"
            className="kv-btn kv-btn-primary"
            disabled={!chosen.length || create.isPending}
          >
            {t('paths.create')}
          </button>
        </form>
      )}
    </div>
  );
}
