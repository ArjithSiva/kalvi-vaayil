import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api.js';

export interface Progress {
  workshopId: string;
  title: string;
  total: number;
  completed: number;
  percent: number;
  nextLesson: { id: string; title: string } | null;
}

export function ProgressBar({ percent }: { percent: number }) {
  return (
    <div
      className="kv-progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

export function ContinueLearning() {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ['courses', 'continue'],
    queryFn: () => apiFetch<{ items: Progress[] }>('/api/v1/courses/continue'),
  });
  if (!query.data?.items.length) return null;
  return (
    <section style={{ marginBottom: '1.25rem' }}>
      <h2>{t('courses.continue')}</h2>
      <div className="kv-stack">
        {query.data.items.slice(0, 3).map((item) => (
          <Link key={item.workshopId} to={`/workshops/${item.workshopId}`} className="kv-card">
            <strong>{item.title}</strong>
            <ProgressBar percent={item.percent} />
            <div className="kv-muted">
              {item.percent}% ·{' '}
              {item.nextLesson
                ? t('courses.next', { title: item.nextLesson.title })
                : t('courses.done')}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
