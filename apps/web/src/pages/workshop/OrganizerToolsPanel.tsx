import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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

function SessionRoster({ workshopId, sessionId }: { workshopId: string; sessionId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const roster = useQuery({
    queryKey: ['participants', workshopId],
    queryFn: () =>
      apiFetch<{ items: { userId: { _id: string; name?: string } | null }[] }>(
        `/api/v1/registrations/workshops/${workshopId}`,
      ),
  });
  const records = useQuery({
    queryKey: ['session-attendance', sessionId],
    queryFn: () =>
      apiFetch<{ items: { userId: { _id: string } | null; status: string }[] }>(
        `/api/v1/attendance/sessions/${sessionId}`,
      ),
  });
  const mark = useMutation({
    mutationFn: (input: { userId: string; status: 'present' | 'absent' }) =>
      apiFetch(`/api/v1/attendance/sessions/${sessionId}/manual`, {
        method: 'POST',
        body: JSON.stringify({ marks: [input] }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['session-attendance', sessionId] }),
  });

  if (roster.isLoading || records.isLoading) {
    return <p className="kv-muted">{t('common.loading')}</p>;
  }
  if (roster.isError || records.isError || mark.isError) {
    return (
      <p className="kv-tag kv-tag-mark" role="alert">
        {t('common.error')}
      </p>
    );
  }
  const present = new Set(
    records.data?.items.filter((r) => r.status === 'present').map((r) => r.userId?._id),
  );
  const people = (roster.data?.items ?? []).flatMap((r) => (r.userId ? [r.userId] : []));
  if (people.length === 0) return <p className="kv-muted">{t('organizer.noParticipants')}</p>;

  return (
    <div className="kv-stack" style={{ marginTop: '0.5rem' }}>
      {people.map((p) => (
        <label key={p._id} className="kv-row">
          <input
            type="checkbox"
            checked={present.has(p._id)}
            disabled={mark.isPending}
            onChange={(e) =>
              mark.mutate({ userId: p._id, status: e.target.checked ? 'present' : 'absent' })
            }
          />
          <span>{p.name}</span>
        </label>
      ))}
    </div>
  );
}

function IssuedCertificates({ workshopId }: { workshopId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const certs = useQuery({
    queryKey: ['issued-certificates', workshopId],
    queryFn: () =>
      apiFetch<{
        items: { id: string; certificateNumber: string; name: string; status: string }[];
      }>(`/api/v1/certificates/workshops/${workshopId}/issued`),
  });
  const revoke = useMutation({
    mutationFn: (input: { id: string; reason: string }) =>
      apiFetch(`/api/v1/certificates/${input.id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: input.reason }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['issued-certificates', workshopId] }),
  });

  const items = certs.data?.items ?? [];
  return (
    <div style={{ marginTop: '1.25rem' }}>
      <h3>{t('organizer.certificates')}</h3>
      {items.length === 0 && <p className="kv-muted">{t('organizer.noCertificates')}</p>}
      <div className="kv-stack">
        {items.map((c) => (
          <div key={c.id} className="kv-row">
            <span>
              {c.name} · {c.certificateNumber}
            </span>
            {c.status === 'revoked' ? (
              <span className="kv-tag kv-tag-mark">{t('organizer.revoked')}</span>
            ) : (
              <button
                type="button"
                className="kv-btn kv-btn-mark"
                disabled={revoke.isPending}
                onClick={() => {
                  const reason = window.prompt(t('organizer.revokeReason'))?.trim();
                  if (reason) revoke.mutate({ id: c.id, reason });
                }}
              >
                {t('organizer.revoke')}
              </button>
            )}
          </div>
        ))}
      </div>
      {revoke.isError && (
        <p className="kv-tag kv-tag-mark" role="alert">
          {revoke.error instanceof Error ? revoke.error.message : t('common.error')}
        </p>
      )}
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
  const [openRoster, setOpenRoster] = useState<string | null>(null);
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
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            style={{ marginLeft: '0.5rem' }}
            onClick={() => setOpenRoster((cur) => (cur === s._id ? null : s._id))}
            aria-expanded={openRoster === s._id}
          >
            {t('organizer.attendance')}
          </button>
          {openQr === s._id && <SessionQr sessionId={s._id} />}
          {openRoster === s._id && <SessionRoster workshopId={workshopId} sessionId={s._id} />}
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

      <IssuedCertificates workshopId={workshopId} />
      <QuizBuilderPanel workshopId={workshopId} />
      <ResourceManagerPanel workshopId={workshopId} />
      <AssignmentsManagerPanel workshopId={workshopId} />
    </section>
  );
}
