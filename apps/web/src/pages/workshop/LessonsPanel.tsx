import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ProgressBar } from '../../components/ContinueLearning.js';
import { apiFetch } from '../../lib/api.js';

interface Lesson {
  id?: string;
  title: string;
  content: string;
  linkUrl: string;
  minutes: number;
  completed?: boolean;
}
interface Module {
  id?: string;
  title: string;
  lessons: Lesson[];
}
interface Outline {
  canManage: boolean;
  modules: Module[];
}

const blankLesson = (): Lesson => ({ title: '', content: '', linkUrl: '', minutes: 5 });

/** Modules and lessons with progress; organizers edit the same outline in place. */
export function LessonsPanel({ workshopId }: { workshopId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Module[] | null>(null);
  const [error, setError] = useState('');
  const base = `/api/v1/courses/workshops/${workshopId}`;
  const key = ['courses', 'outline', workshopId];

  const query = useQuery({ queryKey: key, queryFn: () => apiFetch<Outline>(`${base}/outline`) });
  const done = () => qc.invalidateQueries({ queryKey: ['courses'] });
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : t('common.error'));

  const toggle = useMutation({
    mutationFn: ({ id, completed }: { id: string; completed: boolean }) =>
      apiFetch(`${base}/lessons/${id}/progress`, {
        method: 'POST',
        body: JSON.stringify({ completed }),
      }),
    onSuccess: done,
    onError: fail,
  });
  const save = useMutation({
    mutationFn: (modules: Module[]) =>
      apiFetch<Outline>(`${base}/outline`, {
        method: 'PUT',
        body: JSON.stringify({ modules }),
      }),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      setDraft(null);
      setError('');
      void done();
    },
    onError: fail,
  });

  if (!query.data) return null;
  const { canManage, modules } = query.data;
  if (!canManage && modules.length === 0) return null;
  const lessons = modules.flatMap((m) => m.lessons);
  const completed = lessons.filter((l) => l.completed).length;
  const percent = lessons.length ? Math.round((completed / lessons.length) * 100) : 0;

  const editModule = (mi: number, patch: Partial<Module>) =>
    setDraft((d) => d!.map((m, i) => (i === mi ? { ...m, ...patch } : m)));
  const editLesson = (mi: number, li: number, patch: Partial<Lesson>) =>
    editModule(mi, {
      lessons: draft![mi]!.lessons.map((l, i) => (i === li ? { ...l, ...patch } : l)),
    });

  return (
    <section className="kv-stack" style={{ marginBottom: '1.25rem' }}>
      <div className="kv-row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{t('courses.title')}</h2>
        {canManage && !draft && (
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            onClick={() => setDraft(modules)}
          >
            {t('courses.edit')}
          </button>
        )}
      </div>
      {error && (
        <p className="kv-tag kv-tag-mark" role="alert">
          {error}
        </p>
      )}

      {draft ? (
        <form
          className="kv-stack"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(draft.map((m) => ({ ...m, lessons: m.lessons.map(stripProgress) })));
          }}
        >
          {draft.map((m, mi) => (
            <fieldset key={m.id ?? `m${mi}`} className="kv-card kv-stack">
              <input
                className="kv-input"
                required
                minLength={2}
                aria-label={t('courses.moduleTitle')}
                placeholder={t('courses.moduleTitle')}
                value={m.title}
                onChange={(e) => editModule(mi, { title: e.target.value })}
              />
              {m.lessons.map((l, li) => (
                <div key={l.id ?? `l${li}`} className="kv-stack">
                  <input
                    className="kv-input"
                    required
                    minLength={2}
                    aria-label={t('courses.lessonTitle')}
                    placeholder={t('courses.lessonTitle')}
                    value={l.title}
                    onChange={(e) => editLesson(mi, li, { title: e.target.value })}
                  />
                  <textarea
                    className="kv-input"
                    rows={3}
                    maxLength={5000}
                    aria-label={t('courses.lessonContent')}
                    placeholder={t('courses.lessonContent')}
                    value={l.content}
                    onChange={(e) => editLesson(mi, li, { content: e.target.value })}
                  />
                  <div className="kv-row">
                    <input
                      className="kv-input"
                      type="url"
                      style={{ flex: '1 1 200px' }}
                      aria-label={t('courses.link')}
                      placeholder={t('courses.link')}
                      value={l.linkUrl}
                      onChange={(e) => editLesson(mi, li, { linkUrl: e.target.value })}
                    />
                    <input
                      className="kv-input"
                      type="number"
                      min={1}
                      max={600}
                      style={{ width: 90 }}
                      aria-label={t('courses.minutes')}
                      value={l.minutes}
                      onChange={(e) => editLesson(mi, li, { minutes: Number(e.target.value) })}
                    />
                    <button
                      type="button"
                      className="kv-btn kv-btn-mark"
                      onClick={() =>
                        editModule(mi, { lessons: m.lessons.filter((_, i) => i !== li) })
                      }
                    >
                      {t('community.delete')}
                    </button>
                  </div>
                </div>
              ))}
              <div className="kv-row">
                <button
                  type="button"
                  className="kv-btn kv-btn-secondary"
                  onClick={() => editModule(mi, { lessons: [...m.lessons, blankLesson()] })}
                >
                  {t('courses.addLesson')}
                </button>
                <button
                  type="button"
                  className="kv-btn kv-btn-mark"
                  onClick={() =>
                    window.confirm(t('common.confirmDelete')) &&
                    setDraft(draft.filter((_, i) => i !== mi))
                  }
                >
                  {t('courses.removeModule')}
                </button>
              </div>
            </fieldset>
          ))}
          <div className="kv-row">
            <button
              type="button"
              className="kv-btn kv-btn-secondary"
              onClick={() => setDraft([...draft, { title: '', lessons: [blankLesson()] }])}
            >
              {t('courses.addModule')}
            </button>
            <button type="submit" className="kv-btn kv-btn-primary" disabled={save.isPending}>
              {t('common.save')}
            </button>
            <button
              type="button"
              className="kv-btn kv-btn-secondary"
              onClick={() => setDraft(null)}
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      ) : modules.length === 0 ? (
        <p className="kv-muted">{t('courses.empty')}</p>
      ) : (
        <>
          <ProgressBar percent={percent} />
          <span className="kv-muted">{percent}%</span>
          {modules.map((m) => (
            <div key={m.id}>
              <h3>{m.title}</h3>
              {m.lessons.map((l) => (
                <details key={l.id} className="kv-card" style={{ marginBottom: '0.5rem' }}>
                  <summary>
                    {l.completed ? '✓ ' : ''}
                    {l.title}
                    <span className="kv-muted"> · {t('courses.min', { count: l.minutes })}</span>
                  </summary>
                  {l.content && <p style={{ whiteSpace: 'pre-wrap' }}>{l.content}</p>}
                  {l.linkUrl && (
                    <p>
                      <a href={l.linkUrl} target="_blank" rel="noreferrer">
                        {t('courses.openLink')}
                      </a>
                    </p>
                  )}
                  <button
                    type="button"
                    className={`kv-btn ${l.completed ? 'kv-btn-secondary' : 'kv-btn-primary'}`}
                    onClick={() => toggle.mutate({ id: l.id!, completed: !l.completed })}
                  >
                    {l.completed ? t('courses.markUndone') : t('courses.markDone')}
                  </button>
                </details>
              ))}
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function stripProgress({ completed: _completed, ...lesson }: Lesson): Lesson {
  return lesson;
}
