import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';

interface NotificationItem {
  _id: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ items: NotificationItem[] }>('/api/v1/engagement/notifications'),
  });

  const markRead = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/engagement/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAll = useMutation({
    mutationFn: () => apiFetch('/api/v1/engagement/notifications/read-all', { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  return (
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      <AnimatedContent distance={12}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <h1>{t('notifications.title')}</h1>
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            onClick={() => markAll.mutate()}
          >
            {t('notifications.markAllRead')}
          </button>
        </div>
      </AnimatedContent>

      <hr className="stylus-rule" />

      {query.isLoading ? (
        <Skeleton rows={4} />
      ) : query.data && query.data.items.length > 0 ? (
        <div className="cord-list">
          {query.data.items.map((n) => (
            <article key={n._id} className={`cord-item kv-hero-leaf ${n.isRead ? '' : 'is-live'}`}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                }}
              >
                <strong>{n.title}</strong>
                {!n.isRead && (
                  <button
                    type="button"
                    className="kv-btn kv-btn-secondary"
                    style={{ minHeight: 34, padding: '0 0.65rem' }}
                    onClick={() => markRead.mutate(n._id)}
                  >
                    {t('notifications.markRead')}
                  </button>
                )}
              </div>
              <p className="kv-muted" style={{ marginTop: '0.35rem' }}>
                {n.message}
              </p>
            </article>
          ))}
        </div>
      ) : (
        <p className="kv-muted">{t('notifications.empty')}</p>
      )}
    </div>
  );
}
