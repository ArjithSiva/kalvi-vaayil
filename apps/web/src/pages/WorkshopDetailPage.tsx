import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { Skeleton } from '../components/Skeleton.js';
import { TranslateToggle } from '../components/TranslateToggle.js';
import { ApiError, apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { formatDateTime, safeHttpUrl } from '../lib/format.js';
import { AssignmentsLearnerPanel } from './workshop/AssignmentsLearnerPanel.js';
import { AttendancePanel } from './workshop/AttendancePanel.js';
import { CertificatePanel } from './workshop/CertificatePanel.js';
import { FeedbackPanel } from './workshop/FeedbackPanel.js';
import { LessonsPanel } from './workshop/LessonsPanel.js';
import { MaterialsPanel } from './workshop/MaterialsPanel.js';
import { OrganizerToolsPanel } from './workshop/OrganizerToolsPanel.js';
import { QuizPanel } from './workshop/QuizPanel.js';

type WorkshopMode = 'online' | 'physical' | 'hybrid';
type AttendMode = 'online' | 'physical' | 'both';

interface WorkshopDetailResponse {
  workshop: {
    _id: string;
    title: string;
    description: string;
    mode: WorkshopMode;
    status: string;
    venue: string;
    capacity: number;
    confirmedCount: number;
    organizerId: string;
    topics: string[];
    liveMode?: 'external_link' | 'livekit';
    attendanceThresholdPct?: number;
    liveScheduledMinutes?: number | null;
  };
  sessions: Array<{
    _id: string;
    title: string;
    startTime: string;
    attendanceMode: string;
    meetingLink?: string;
    hasMeetingLink?: boolean;
  }>;
}

interface RegResponse {
  registrations: Array<{
    _id: string;
    status?: string;
    mode: AttendMode;
    workshopId: { _id: string };
  }>;
  waitlist: Array<{ _id: string; position: number; workshopId: { _id: string } }>;
}

export function WorkshopDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [attendAs, setAttendAs] = useState<AttendMode>('online');
  const [question, setQuestion] = useState('');
  const [chatReply, setChatReply] = useState<string | null>(null);
  const [translatedDesc, setTranslatedDesc] = useState<string | null>(null);

  const detail = useQuery({
    queryKey: ['workshop', id, user?.id ?? 'guest'],
    queryFn: () => apiFetch<WorkshopDetailResponse>(`/api/v1/workshops/${id}`),
    enabled: Boolean(id),
    retry: false,
  });

  const regs = useQuery({
    queryKey: ['registrations', 'me'],
    queryFn: () => apiFetch<RegResponse>('/api/v1/registrations/me'),
    enabled: Boolean(user),
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['workshop', id] });
    void qc.invalidateQueries({ queryKey: ['registrations', 'me'] });
  };
  const fail = (err: unknown) => setNotice(err instanceof Error ? err.message : t('common.error'));

  const registerMutation = useMutation({
    mutationFn: (mode: AttendMode) =>
      apiFetch<{ status?: string; position?: number }>(`/api/v1/registrations/workshops/${id}`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      }),
    onSuccess: (res) => {
      setNotice(
        res.status === 'waitlisted'
          ? `${t('workshop.waitlistedOk')} (${t('workshop.waitlisted', { position: res.position ?? 1 })})`
          : t('workshop.registeredOk'),
      );
      refresh();
    },
    onError: fail,
  });

  const leaveMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ status?: string }>(`/api/v1/registrations/workshops/${id}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      setNotice(
        res?.status === 'left_waitlist' ? t('workshop.leftWaitlist') : t('workshop.cancelledOk'),
      );
      refresh();
    },
    onError: fail,
  });

  const askWorkshop = async (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !id) return;
    try {
      const res = await apiFetch<{ reply: string }>(`/api/v1/ai/workshops/${id}/chat`, {
        method: 'POST',
        body: JSON.stringify({ message: question }),
      });
      setChatReply(res.reply);
      setQuestion('');
    } catch (err) {
      setChatReply(err instanceof Error ? err.message : t('common.error'));
    }
  };

  if (detail.isLoading) return <Skeleton rows={6} />;
  if (!detail.data) {
    const missing = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <div>
        <p className="kv-muted">{missing ? t('workshop.notFound') : t('common.error')}</p>
        <Link to="/discover" viewTransition className="kv-btn kv-btn-secondary">
          {t('workshop.backToDiscover')}
        </Link>
      </div>
    );
  }

  const { workshop, sessions } = detail.data;
  const registration = regs.data?.registrations.find((r) => r.workshopId._id === workshop._id);
  const isConfirmed = registration?.status === 'confirmed';
  const waitlistEntry = regs.data?.waitlist.find((w) => w.workshopId._id === workshop._id);
  const isManager = Boolean(user && (user.role === 'admin' || workshop.organizerId === user.id));
  const isMember = isConfirmed || isManager;
  const isOpen = workshop.status === 'published';
  const full = workshop.confirmedCount >= workshop.capacity;
  const seatsLeft = Math.max(0, workshop.capacity - workshop.confirmedCount);
  const attendOptions: AttendMode[] =
    workshop.mode === 'hybrid'
      ? ['online', 'physical', 'both']
      : [workshop.mode === 'online' ? 'online' : 'physical'];
  const chosenMode = attendOptions.includes(attendAs) ? attendAs : (attendOptions[0] ?? 'online');
  const needsGatePass =
    registration && registration.mode !== 'online' && workshop.mode !== 'online';

  return (
    <div className="kv-split">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <AnimatedContent distance={12}>
          <Link to="/discover" viewTransition className="kv-muted">
            {t('workshop.backToDiscover')}
          </Link>
          <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="kv-tag">{t(`workshop.mode.${workshop.mode}`)}</span>
            {workshop.status !== 'published' && (
              <span className="kv-tag kv-tag-mark">{t(`workshop.status.${workshop.status}`)}</span>
            )}
          </div>
          <h1 style={{ marginTop: '0.5rem' }}>{workshop.title}</h1>
          <p className="kv-muted">{translatedDesc ?? workshop.description}</p>
          {workshop.description && (
            <div style={{ marginBottom: '0.5rem' }}>
              <TranslateToggle text={workshop.description} onTranslated={setTranslatedDesc} />
            </div>
          )}
          {isOpen && (
            <p className="kv-muted">
              {full ? t('workshop.full') : t('workshop.seatsLeft', { count: seatsLeft })}
            </p>
          )}

          {notice && (
            <p className="kv-tag" role="status" style={{ marginBottom: '0.75rem' }}>
              {notice}
            </p>
          )}

          <div
            style={{
              display: 'flex',
              gap: '0.65rem',
              flexWrap: 'wrap',
              alignItems: 'center',
              marginTop: '0.75rem',
            }}
          >
            {!user ? (
              <Link to="/login" viewTransition className="kv-btn kv-btn-primary">
                {t('workshop.signInToRegister')}
              </Link>
            ) : registration ? (
              <>
                <span className="kv-tag">{t('workshop.registered')}</span>
                {needsGatePass && (
                  <Link
                    to={`/gatepass/${workshop._id}`}
                    viewTransition
                    className="kv-btn kv-btn-secondary"
                  >
                    {t('workshop.openGatePass')}
                  </Link>
                )}
                <button
                  type="button"
                  className="kv-btn kv-btn-secondary"
                  disabled={leaveMutation.isPending}
                  onClick={() => leaveMutation.mutate()}
                >
                  {t('workshop.cancelRegistration')}
                </button>
              </>
            ) : waitlistEntry ? (
              <>
                <span className="kv-tag">
                  {t('workshop.waitlisted', { position: waitlistEntry.position })}
                </span>
                <button
                  type="button"
                  className="kv-btn kv-btn-secondary"
                  disabled={leaveMutation.isPending}
                  onClick={() => leaveMutation.mutate()}
                >
                  {t('workshop.leaveWaitlist')}
                </button>
              </>
            ) : isManager ? null : isOpen ? (
              <>
                {attendOptions.length > 1 && (
                  <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <span>{t('workshop.attendAs')}</span>
                    <select
                      className="kv-input"
                      value={chosenMode}
                      onChange={(e) => setAttendAs(e.target.value as AttendMode)}
                    >
                      {attendOptions.map((m) => (
                        <option key={m} value={m}>
                          {t(`workshop.attend.${m}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  type="button"
                  className="kv-btn kv-btn-primary"
                  disabled={registerMutation.isPending || regs.isLoading}
                  onClick={() => registerMutation.mutate(chosenMode)}
                >
                  {full ? t('workshop.joinWaitlist') : t('workshop.register')}
                </button>
              </>
            ) : null}
          </div>
        </AnimatedContent>

        <hr className="stylus-rule" />

        <AnimatedContent distance={14} delayMs={60}>
          <h2>{t('workshop.sessions')}</h2>
          {isMember && workshop.liveMode === 'livekit' && (
            <div style={{ marginBottom: '0.75rem' }}>
              <Link to={`/workshops/${workshop._id}/live`} className="kv-btn kv-btn-primary">
                {t('live.joinClass')}
              </Link>
            </div>
          )}
          {sessions.length > 0 ? (
            <div className="cord-list">
              {sessions.map((s) => {
                const link = safeHttpUrl(s.meetingLink);
                return (
                  <div key={s._id} className="cord-item">
                    <strong>{s.title}</strong>
                    <div className="kv-muted" style={{ fontSize: '0.9rem' }}>
                      {formatDateTime(s.startTime, i18n.language)}
                    </div>
                    {link ? (
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="kv-btn kv-btn-secondary"
                      >
                        {t('workshop.joinLink')}
                      </a>
                    ) : s.hasMeetingLink ? (
                      <p
                        className="kv-muted"
                        style={{ margin: '0.25rem 0 0', fontSize: '0.85rem' }}
                      >
                        {t('workshop.linkAfterRegister')}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="kv-muted">{t('workshop.noSessions')}</p>
          )}
        </AnimatedContent>

        {isMember ? (
          <>
            {isConfirmed && sessions.length > 0 && <AttendancePanel workshopId={workshop._id} />}
            {isMember && <LessonsPanel workshopId={workshop._id} />}
            <MaterialsPanel workshopId={workshop._id} />
            {isMember && (
              <p>
                <Link
                  to={`/community?workshop=${workshop._id}`}
                  className="kv-btn kv-btn-secondary"
                >
                  {t('community.workshopBoard')}
                </Link>
              </p>
            )}
            {isConfirmed && <AssignmentsLearnerPanel workshopId={workshop._id} />}
            <QuizPanel workshopId={workshop._id} />
            {isConfirmed && <CertificatePanel workshopId={workshop._id} />}
            {isManager && (
              <OrganizerToolsPanel
                workshopId={workshop._id}
                sessions={sessions}
                liveMode={workshop.liveMode ?? 'external_link'}
                attendanceThresholdPct={workshop.attendanceThresholdPct ?? 70}
                liveScheduledMinutes={workshop.liveScheduledMinutes ?? null}
              />
            )}
          </>
        ) : (
          <p className="kv-muted">{t('workshop.membersOnly')}</p>
        )}

        <FeedbackPanel workshopId={workshop._id} canSubmit={isConfirmed} />
      </div>

      <AnimatedContent distance={16} delayMs={100}>
        <aside className="kv-hero-leaf" style={{ borderLeftColor: 'var(--kv-mark)' }}>
          <h2>{t('workshop.ai.chat')}</h2>
          {user ? (
            <>
              <form
                onSubmit={askWorkshop}
                style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}
              >
                <input
                  className="kv-input"
                  placeholder={t('tutor.placeholder')}
                  aria-label={t('tutor.placeholder')}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
                <button type="submit" className="kv-btn kv-btn-primary">
                  {t('tutor.send')}
                </button>
              </form>
              {chatReply && (
                <p
                  style={{
                    marginTop: '1rem',
                    background: 'var(--kv-surface-alt)',
                    padding: '0.75rem',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {chatReply}
                </p>
              )}
            </>
          ) : (
            <Link to="/login" viewTransition className="kv-btn kv-btn-primary">
              {t('auth.login')}
            </Link>
          )}
        </aside>
      </AnimatedContent>
    </div>
  );
}
