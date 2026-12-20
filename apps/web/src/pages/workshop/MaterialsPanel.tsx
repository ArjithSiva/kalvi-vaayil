import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TranslateToggle } from '../../components/TranslateToggle.js';
import { apiFetch } from '../../lib/api.js';
import { formatDateTime, safeHttpUrl } from '../../lib/format.js';

interface Announcement {
  _id: string;
  title: string;
  content: string;
  createdAt: string;
}
interface ResourceRow {
  _id: string;
  title: string;
  description?: string;
  type: string;
  downloadUrl?: string;
}

export function MaterialsPanel({ workshopId }: { workshopId: string }) {
  const { t, i18n } = useTranslation();
  const [translatedAnnouncements, setTranslatedAnnouncements] = useState<Record<string, string>>(
    {},
  );

  const announcements = useQuery({
    queryKey: ['announcements', workshopId],
    queryFn: () =>
      apiFetch<{ items: Announcement[] }>(
        `/api/v1/engagement/workshops/${workshopId}/announcements`,
      ),
  });
  const resources = useQuery({
    queryKey: ['resources', workshopId],
    queryFn: () =>
      apiFetch<{ items: ResourceRow[] }>(`/api/v1/learning/workshops/${workshopId}/resources`),
  });

  return (
    <>
      <section>
        <h2>{t('announcements.title')}</h2>
        {(announcements.data?.items ?? []).length === 0 ? (
          <p className="kv-muted">{t('announcements.empty')}</p>
        ) : (
          <div className="cord-list">
            {announcements.data?.items.map((a) => (
              <div key={a._id} className="cord-item">
                <strong>{a.title}</strong>
                <div className="kv-muted" style={{ fontSize: '0.85rem' }}>
                  {formatDateTime(a.createdAt, i18n.language)}
                </div>
                <p style={{ whiteSpace: 'pre-wrap', margin: '0.35rem 0 0' }}>
                  {translatedAnnouncements[a._id] ?? a.content}
                </p>
                <div style={{ marginTop: '0.4rem' }}>
                  <TranslateToggle
                    text={a.content}
                    onTranslated={(tr) =>
                      setTranslatedAnnouncements((prev) => {
                        const next = { ...prev };
                        if (tr) next[a._id] = tr;
                        else delete next[a._id];
                        return next;
                      })
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2>{t('workshop.resources')}</h2>
        {(resources.data?.items ?? []).length === 0 ? (
          <p className="kv-muted">{t('workshop.noResources')}</p>
        ) : (
          <div className="cord-list">
            {resources.data?.items.map((r) => {
              const url = safeHttpUrl(r.downloadUrl);
              return (
                <div key={r._id} className="cord-item">
                  <strong>{r.title}</strong>
                  {r.description && (
                    <p className="kv-muted" style={{ margin: '0.2rem 0' }}>
                      {r.description}
                    </p>
                  )}
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="kv-btn kv-btn-secondary"
                    >
                      {t('workshop.openResource')}
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
