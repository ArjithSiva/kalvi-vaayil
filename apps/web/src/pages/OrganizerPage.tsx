import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { QrImage } from '../components/QrImage.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';

interface WorkshopRow {
  _id: string;
  title: string;
  mode: 'online' | 'physical' | 'hybrid';
  status: string;
  capacity: number;
  confirmedCount: number;
}

interface SessionRow {
  _id: string;
  title: string;
  startTime: string;
  attendanceMode: string;
}

export function OrganizerPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<'online' | 'physical' | 'hybrid'>('online');
  const [venue, setVenue] = useState('');
  const [capacity, setCapacity] = useState(50);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sessionTitle, setSessionTitle] = useState('');
  const [sessionStart, setSessionStart] = useState('');
  const [sessionLink, setSessionLink] = useState('');
  const [qrToken, setQrToken] = useState<{ token: string; expiresInSeconds?: number } | null>(null);

  const isAllowed = user?.role === 'organizer' || user?.role === 'admin';

  const workshopsQuery = useQuery({
    queryKey: ['workshops', 'organizer', user?.id],
    queryFn: () => {
      const qs =
        user?.role === 'admin'
          ? '?limit=50'
          : `?organizerId=${encodeURIComponent(user?.id ?? '')}&limit=50`;
      return apiFetch<{ items: WorkshopRow[] }>(`/api/v1/workshops${qs}`);
    },
    enabled: Boolean(user && isAllowed),
  });

  const sessionsQuery = useQuery({
    queryKey: ['workshop-sessions', selectedId],
    queryFn: () => apiFetch<{ items: SessionRow[] }>(`/api/v1/workshops/${selectedId}/sessions`),
    enabled: Boolean(selectedId && isAllowed),
  });

  const createWorkshop = useMutation({
    mutationFn: () =>
      apiFetch<WorkshopRow>('/api/v1/workshops', {
        method: 'POST',
        body: JSON.stringify({ title, description, mode, venue, capacity: Number(capacity) }),
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setVenue('');
      setNotice(t('common.success'));
      void qc.invalidateQueries({ queryKey: ['workshops'] });
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : t('common.error')),
  });

  const publishWorkshop = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/workshops/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'published' }),
      }),
    onSuccess: () => {
      setNotice(t('common.success'));
      void qc.invalidateQueries({ queryKey: ['workshops'] });
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : t('common.error')),
  });

  const addSession = useMutation({
    mutationFn: () => {
      const start = new Date(sessionStart || Date.now() + 3600_000);
      const end = new Date(start.getTime() + 60 * 60_000);
      return apiFetch(`/api/v1/workshops/${selectedId}/sessions`, {
        method: 'POST',
        body: JSON.stringify({
          title: sessionTitle,
          date: start.toISOString(),
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          attendanceMode: 'qr',
          ...(sessionLink.trim() ? { meetingLink: sessionLink.trim() } : {}),
        }),
      });
    },
    onSuccess: () => {
      setSessionTitle('');
      setSessionStart('');
      setSessionLink('');
      setNotice(t('common.success'));
      void qc.invalidateQueries({ queryKey: ['workshop-sessions', selectedId] });
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : t('common.error')),
  });

  const fetchQr = async (sessionId: string) => {
    try {
      const res = await apiFetch<{ token: string; expiresInSeconds?: number }>(
        `/api/v1/attendance/sessions/${sessionId}/qr`,
      );
      setQrToken(res);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('common.error'));
    }
  };

  if (!isAllowed) {
    return (
      <AnimatedContent distance={12}>
        <h1>{t('organizer.title')}</h1>
        <p className="kv-muted">{t('organizer.forbidden')}</p>
      </AnimatedContent>
    );
  }

  const onCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    createWorkshop.mutate();
  };

  const onAddSession = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedId || !sessionTitle.trim()) return;
    addSession.mutate();
  };

  return (
    <div className="kv-split">
      <div>
        <AnimatedContent distance={12}>
          <h1>{t('organizer.title')}</h1>
          <p className="kv-muted">{t('organizer.subtitle')}</p>
          <p className="kv-muted" style={{ fontSize: '0.9rem' }}>
            {t('organizer.toolsHint')}
          </p>
          {notice && (
            <p className="kv-tag" role="status">
              {notice}
            </p>
          )}
        </AnimatedContent>

        <hr className="stylus-rule" />

        <AnimatedContent distance={14}>
          <h2>{t('organizer.myWorkshops')}</h2>
          {workshopsQuery.isLoading ? (
            <Skeleton rows={4} />
          ) : workshopsQuery.data && workshopsQuery.data.items.length > 0 ? (
            <div className="cord-list">
              {workshopsQuery.data.items.map((w) => (
                <article key={w._id} className="cord-item kv-hero-leaf">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                    }}
                  >
                    <span className="kv-tag">{t(`workshop.mode.${w.mode}`)}</span>
                    <span className="kv-muted">{`${w.status} | ${w.confirmedCount}/${w.capacity}`}</span>
                  </div>
                  <h3 style={{ marginTop: '0.5rem' }}>{w.title}</h3>
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.5rem',
                      flexWrap: 'wrap',
                      marginTop: '0.5rem',
                    }}
                  >
                    {w.status === 'draft' && (
                      <button
                        type="button"
                        className="kv-btn kv-btn-primary"
                        onClick={() => publishWorkshop.mutate(w._id)}
                      >
                        {t('organizer.publish')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="kv-btn kv-btn-secondary"
                      onClick={() => {
                        setSelectedId(w._id);
                        setQrToken(null);
                      }}
                    >
                      {t('organizer.manageSessions')}
                    </button>
                    <Link
                      to={`/workshops/${w._id}`}
                      viewTransition
                      className="kv-btn kv-btn-secondary"
                    >
                      {t('workshop.viewDetails')}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="kv-muted">{t('organizer.empty')}</p>
          )}
        </AnimatedContent>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <AnimatedContent distance={14} delayMs={60}>
          <section className="kv-hero-leaf">
            <h2>{t('organizer.createWorkshop')}</h2>
            <form
              onSubmit={onCreate}
              style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
            >
              <input
                className="kv-input"
                placeholder={t('organizer.workshopTitle')}
                required
                minLength={3}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <textarea
                className="kv-input"
                placeholder={t('organizer.workshopDesc')}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <select
                  className="kv-input"
                  style={{ flex: 1, minWidth: 140 }}
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'online' | 'physical' | 'hybrid')}
                >
                  <option value="online">{t('workshop.mode.online')}</option>
                  <option value="physical">{t('workshop.mode.physical')}</option>
                  <option value="hybrid">{t('workshop.mode.hybrid')}</option>
                </select>
                <input
                  className="kv-input"
                  style={{ flex: 1, minWidth: 120 }}
                  type="number"
                  min={1}
                  max={5000}
                  value={capacity}
                  onChange={(e) => setCapacity(Number(e.target.value))}
                />
              </div>
              {mode !== 'online' && (
                <input
                  className="kv-input"
                  placeholder={t('organizer.venue')}
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                />
              )}
              <button
                type="submit"
                disabled={createWorkshop.isPending}
                className="kv-btn kv-btn-primary"
              >
                {t('organizer.createWorkshop')}
              </button>
            </form>
          </section>
        </AnimatedContent>

        {selectedId && (
          <AnimatedContent distance={14} delayMs={100}>
            <section className="kv-hero-leaf" style={{ borderLeftColor: 'var(--kv-mark)' }}>
              <h2>{t('workshop.sessions')}</h2>
              <form
                onSubmit={onAddSession}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem',
                  marginBottom: '1rem',
                }}
              >
                <input
                  className="kv-input"
                  placeholder={t('organizer.sessionTitle')}
                  required
                  value={sessionTitle}
                  onChange={(e) => setSessionTitle(e.target.value)}
                />
                <input
                  className="kv-input"
                  type="datetime-local"
                  value={sessionStart}
                  onChange={(e) => setSessionStart(e.target.value)}
                />
                <input
                  className="kv-input"
                  type="url"
                  placeholder={t('organizer.workshop.meetLink')}
                  value={sessionLink}
                  onChange={(e) => setSessionLink(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={addSession.isPending}
                  className="kv-btn kv-btn-primary"
                >
                  {t('organizer.addSession')}
                </button>
              </form>

              {sessionsQuery.isLoading ? (
                <Skeleton rows={2} />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {(sessionsQuery.data?.items ?? []).map((s) => (
                    <div
                      key={s._id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                        paddingTop: '0.5rem',
                        borderTop: '1px solid var(--kv-line)',
                      }}
                    >
                      <span>{s.title}</span>
                      <button
                        type="button"
                        className="kv-btn kv-btn-secondary"
                        style={{ minHeight: 36, padding: '0 0.7rem' }}
                        onClick={() => void fetchQr(s._id)}
                      >
                        {t('organizer.rotateQr')}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {qrToken && (
                <div
                  style={{
                    marginTop: '1rem',
                    padding: '0.75rem',
                    background: 'var(--kv-surface-alt)',
                    border: '1px solid var(--kv-line)',
                  }}
                >
                  <div className="kv-muted" style={{ fontSize: '0.85rem' }}>
                    {t('organizer.qrReady')}
                  </div>
                  <QrImage value={qrToken.token} label={t('organizer.qrReady')} />
                  <p className="kv-muted" style={{ fontSize: '0.85rem' }}>
                    {t('organizer.qrHint')}
                  </p>
                </div>
              )}
            </section>
          </AnimatedContent>
        )}
      </div>
    </div>
  );
}
