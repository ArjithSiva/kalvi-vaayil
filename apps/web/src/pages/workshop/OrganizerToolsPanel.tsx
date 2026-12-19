import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { QrImage } from '../../components/QrImage.js';
import { TokenEntry } from '../../components/TokenEntry.js';
import { apiFetch } from '../../lib/api.js';
import { AssignmentsManagerPanel } from './AssignmentsManagerPanel.js';
import { QuizBuilderPanel } from './QuizBuilderPanel.js';
import { ResourceManagerPanel } from './ResourceManagerPanel.js';

interface SessionRow {
  _id: string;
  title: string;
}

function SessionQr({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      void apiFetch<{ token: string }>(`/api/v1/attendance/sessions/${sessionId}/qr`)
        .then((res) => live && setToken(res.token))
        .catch(() => undefined);
    load();
    // The token rotates every 30 s; refresh a little earlier so the shown code is never stale.
    const timer = window.setInterval(load, 25_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [sessionId]);

  return (
    <div style={{ marginTop: '0.5rem' }}>
      {token ? <QrImage value={token} label={t('organizer.qrReady')} /> : null}
      <p className="kv-muted" style={{ fontSize: '0.85rem' }}>
        {t('organizer.qrHint')}
      </p>
    </div>
  );
}

export function OrganizerToolsPanel({
  workshopId,
  sessions,
}: {
  workshopId: string;
  sessions: SessionRow[];
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [openQr, setOpenQr] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const post = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/v1/engagement/workshops/${workshopId}/announcements`, {
        method: 'POST',
        body: JSON.stringify({ title, content }),
      });
      setTitle('');
      setContent('');
      setNotice(t('announcements.sentNotification'));
      void qc.invalidateQueries({ queryKey: ['announcements', workshopId] });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const checkIn = async (token: string) => {
    const res = await apiFetch<{ participant?: { name?: string }; sessionTitle?: string }>(
      '/api/v1/gatepass/scan',
      {
        method: 'POST',
        body: JSON.stringify({ token }),
      },
    );
    return t('organizer.checkedIn', {
      name: res.participant?.name ?? '',
      session: res.sessionTitle ?? '',
    });
  };

  return (
    <section className="kv-hero-leaf" style={{ borderLeftColor: 'var(--kv-mark)' }}>
      <h2>{t('organizer.tools')}</h2>

      <h3>{t('workshop.sessions')}</h3>
      {sessions.map((s) => (
        <div key={s._id} style={{ marginBottom: '0.5rem' }}>
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            onClick={() => setOpenQr((cur) => (cur === s._id ? null : s._id))}
            aria-expanded={openQr === s._id}
          >
            {s.title} · {t('organizer.rotateQr')}
          </button>
          {openQr === s._id && <SessionQr sessionId={s._id} />}
        </div>
      ))}

      <h3 style={{ marginTop: '1.25rem' }}>{t('organizer.scanPass')}</h3>
      <TokenEntry
        onSubmit={checkIn}
        placeholder={t('organizer.passPlaceholder')}
        submitLabel={t('organizer.checkIn')}
      />

      <h3 style={{ marginTop: '1.25rem' }}>{t('announcements.post')}</h3>
      <form onSubmit={post} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <input
          className="kv-input"
          required
          minLength={2}
          maxLength={160}
          placeholder={t('announcements.titlePlaceholder')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className="kv-input"
          required
          minLength={2}
          maxLength={4000}
          rows={4}
          placeholder={t('announcements.messagePlaceholder')}
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
        <button type="submit" className="kv-btn kv-btn-primary" style={{ alignSelf: 'flex-start' }}>
          {t('announcements.post')}
        </button>
      </form>
      {notice && (
        <p className="kv-tag" role="status" style={{ marginTop: '0.5rem' }}>
          {notice}
        </p>
      )}

      <QuizBuilderPanel workshopId={workshopId} />
      <ResourceManagerPanel workshopId={workshopId} />
      <AssignmentsManagerPanel workshopId={workshopId} />
    </section>
  );
}
