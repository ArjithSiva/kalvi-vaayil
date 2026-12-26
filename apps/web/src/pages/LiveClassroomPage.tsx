import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  VideoTrack,
  useChat,
  useLocalParticipant,
  useParticipants,
  useTracks,
  type TrackReferenceOrPlaceholder,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import {
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  LiveAttendanceSummary,
  LiveStatusResponse,
  LiveTokenResponse,
} from '@kalvi/contracts';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch, getAccessToken } from '../lib/api.js';
import { safeHttpUrl } from '../lib/format.js';
import '../styles/live-classroom.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

function stopMediaStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

function readHandRaised(metadata?: string): boolean {
  if (!metadata) return false;
  try {
    const parsed = JSON.parse(metadata) as { handRaised?: unknown };
    return parsed.handRaised === true;
  } catch {
    return false;
  }
}

function isTrackRef(t: TrackReferenceOrPlaceholder): t is TrackReferenceOrPlaceholder & {
  publication: NonNullable<TrackReferenceOrPlaceholder['publication']>;
} {
  return Boolean(t.publication?.track);
}

function ClassroomStage({
  workshopId,
  sessionId,
  isHost,
  thresholdPct,
  onLeave,
  onEndAll,
}: {
  workshopId: string;
  sessionId: string;
  isHost: boolean;
  thresholdPct: number;
  onLeave: () => void;
  onEndAll: () => void;
}) {
  const { t } = useTranslation();
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const tracks = useTracks([Track.Source.Camera, Track.Source.ScreenShare], {
    onlySubscribed: false,
  });
  const { chatMessages, send } = useChat();
  const [sideTab, setSideTab] = useState<'none' | 'chat' | 'people'>('none');
  const [chatText, setChatText] = useState('');
  const [handRaised, setHandRaised] = useState(false);

  const attendance = useQuery({
    queryKey: ['live-attendance', workshopId, sessionId],
    queryFn: () =>
      apiFetch<LiveAttendanceSummary>(
        `/api/v1/workshops/${workshopId}/live/attendance?sessionId=${encodeURIComponent(sessionId)}`,
      ),
    refetchInterval: 30_000,
  });

  // Periodic heartbeat as local-dev fallback (webhooks remain authoritative in production).
  useEffect(() => {
    const sendBeat = (action: 'join' | 'heartbeat' | 'leave') => {
      void apiFetch(`/api/v1/workshops/${workshopId}/live/heartbeat`, {
        method: 'POST',
        body: JSON.stringify({ action, sessionId }),
      }).catch(() => undefined);
    };
    sendBeat('join');
    const timer = window.setInterval(() => sendBeat('heartbeat'), 60_000);
    return () => {
      window.clearInterval(timer);
      const token = getAccessToken();
      if (token) {
        void fetch(`${API_BASE}/api/v1/workshops/${workshopId}/live/heartbeat`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'leave', sessionId }),
        }).catch(() => undefined);
      }
    };
  }, [workshopId, sessionId]);

  const toggleHand = async () => {
    const next = !handRaised;
    setHandRaised(next);
    await localParticipant.setMetadata(JSON.stringify({ handRaised: next })).catch(() => undefined);
  };

  const raisedQueue = participants.filter((p) => readHandRaised(p.metadata));
  const myAttendance = attendance.data?.items[0];
  const camOn = localParticipant.isCameraEnabled;
  const micOn = localParticipant.isMicrophoneEnabled;
  const screenOn = localParticipant.isScreenShareEnabled;

  return (
    <>
      <RoomAudioRenderer />

      {!isHost && myAttendance && (
        <div className="kv-card" style={{ padding: '0.65rem 0.9rem' }}>
          <div
            className="kv-row"
            style={{ justifyContent: 'space-between', marginBottom: '0.3rem' }}
          >
            <span>{t('live.attendanceProgress', { pct: myAttendance.progressPct })}</span>
            <span className="kv-muted">
              {myAttendance.attendedMinutes}m · {t('live.thresholdShort', { pct: thresholdPct })}
            </span>
          </div>
          <div
            className="kv-live-progress"
            role="progressbar"
            aria-valuenow={myAttendance.progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="kv-live-progress-fill"
              style={{ width: `${myAttendance.progressPct}%` }}
            />
          </div>
        </div>
      )}

      {isHost && raisedQueue.length > 0 && (
        <div className="kv-card" role="status" style={{ borderLeft: '3px solid var(--kv-mark)' }}>
          <strong>{t('live.raisedHands', { count: raisedQueue.length })}:</strong>{' '}
          {raisedQueue.map((p) => p.name || p.identity).join(', ')}
        </div>
      )}

      <div className={`kv-live-stage-wrap ${sideTab !== 'none' ? 'has-side' : ''}`}>
        <div className="kv-live-grid">
          {tracks.filter(isTrackRef).map((ref) => (
            <div key={`${ref.participant.identity}-${ref.source}`} className="kv-live-tile">
              <VideoTrack trackRef={ref} />
              <div className="kv-live-tile-label">
                {readHandRaised(ref.participant.metadata) && (
                  <Hand size={14} color="var(--kv-mark)" aria-label={t('live.handRaised')} />
                )}
                <span>
                  {ref.participant.name || ref.participant.identity}
                  {ref.source === Track.Source.ScreenShare ? ` (${t('live.screen')})` : ''}
                </span>
              </div>
            </div>
          ))}
          {tracks.filter(isTrackRef).length === 0 && (
            <div className="kv-live-tile">
              <span className="kv-muted">{t('live.waitingVideo')}</span>
            </div>
          )}
        </div>

        {sideTab === 'chat' && (
          <aside className="kv-live-side" aria-label={t('live.chat')}>
            <strong>{t('live.chat')}</strong>
            <div className="kv-stack" style={{ flex: 1 }}>
              {chatMessages.map((msg) => (
                <div key={msg.id} style={{ fontSize: '0.9rem' }}>
                  <strong>{msg.from?.name || msg.from?.identity}: </strong>
                  <span>{msg.message}</span>
                </div>
              ))}
              {chatMessages.length === 0 && <p className="kv-muted">{t('live.chatEmpty')}</p>}
            </div>
            <form
              className="kv-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatText.trim()) return;
                void send(chatText.trim());
                setChatText('');
              }}
            >
              <input
                className="kv-input"
                style={{ flex: 1 }}
                placeholder={t('live.chatPlaceholder')}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
              />
              <button type="submit" className="kv-btn kv-btn-primary">
                {t('tutor.send')}
              </button>
            </form>
          </aside>
        )}

        {sideTab === 'people' && (
          <aside className="kv-live-side" aria-label={t('live.participants')}>
            <strong>
              {t('live.participants')} ({participants.length})
            </strong>
            <div className="kv-stack">
              {participants.map((p) => (
                <div
                  key={p.identity}
                  className="kv-row"
                  style={{ justifyContent: 'space-between' }}
                >
                  <span>{p.name || p.identity}</span>
                  {readHandRaised(p.metadata) && (
                    <Hand size={15} color="var(--kv-mark)" aria-label={t('live.handRaised')} />
                  )}
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>

      <div className="kv-live-controls">
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          onClick={() => void localParticipant.setMicrophoneEnabled(!micOn)}
        >
          {micOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
          <span>{micOn ? t('live.mute') : t('live.unmute')}</span>
        </button>
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          onClick={() => void localParticipant.setCameraEnabled(!camOn)}
        >
          {camOn ? (
            <Video size={16} aria-hidden="true" />
          ) : (
            <VideoOff size={16} aria-hidden="true" />
          )}
          <span>{camOn ? t('live.camOff') : t('live.camOn')}</span>
        </button>
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          onClick={() => void localParticipant.setScreenShareEnabled(!screenOn)}
        >
          <MonitorUp size={16} aria-hidden="true" />
          <span>{screenOn ? t('live.stopShare') : t('live.shareScreen')}</span>
        </button>
        <button
          type="button"
          className={`kv-btn ${handRaised ? 'kv-btn-primary' : 'kv-btn-secondary'}`}
          onClick={() => void toggleHand()}
        >
          <Hand size={16} aria-hidden="true" />
          <span>{handRaised ? t('live.lowerHand') : t('live.raiseHand')}</span>
        </button>
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          onClick={() => setSideTab((cur) => (cur === 'chat' ? 'none' : 'chat'))}
        >
          <MessageSquare size={16} aria-hidden="true" />
          <span>{t('live.chat')}</span>
        </button>
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          onClick={() => setSideTab((cur) => (cur === 'people' ? 'none' : 'people'))}
        >
          <Users size={16} aria-hidden="true" />
          <span>{participants.length}</span>
        </button>
        <button type="button" className="kv-btn kv-btn-secondary" onClick={onLeave}>
          <PhoneOff size={16} aria-hidden="true" />
          <span>{t('live.leave')}</span>
        </button>
        {isHost && (
          <button type="button" className="kv-btn kv-btn-mark" onClick={onEndAll}>
            <span>{t('live.endForAll')}</span>
          </button>
        )}
      </div>
    </>
  );
}

export function LiveClassroomPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camPreview, setCamPreview] = useState(true);
  const [micPreview, setMicPreview] = useState(true);
  const [tokenData, setTokenData] = useState<LiveTokenResponse | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const statusQuery = useQuery({
    queryKey: ['live-status', id],
    queryFn: () => apiFetch<LiveStatusResponse>(`/api/v1/workshops/${id}/live/status`),
    enabled: Boolean(id),
    retry: false,
  });

  const stopPreview = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  // Pre-join camera/mic preview with explicit MediaStream track cleanup on leave/unmount.
  useEffect(() => {
    if (tokenData || !statusQuery.data?.configured || !statusQuery.data?.canJoin) {
      stopPreview();
      return;
    }
    if (!camPreview && !micPreview) {
      stopPreview();
      return;
    }
    let cancelled = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: camPreview, audio: micPreview })
      .then((stream) => {
        if (cancelled) {
          stopMediaStream(stream);
          return;
        }
        stopMediaStream(streamRef.current);
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      stopPreview();
    };
  }, [
    tokenData,
    statusQuery.data?.configured,
    statusQuery.data?.canJoin,
    camPreview,
    micPreview,
    stopPreview,
  ]);

  if (statusQuery.isLoading) return <Skeleton rows={5} />;
  const status = statusQuery.data;
  if (!status || !id) {
    return (
      <div className="kv-live-shell">
        <p className="kv-tag kv-tag-mark">{t('common.error')}</p>
        <Link to={`/workshops/${id ?? ''}`} className="kv-btn kv-btn-secondary">
          {t('live.backToWorkshop')}
        </Link>
      </div>
    );
  }

  const fallback = safeHttpUrl(status.fallbackUrl);

  const handleJoin = async () => {
    setJoinError(null);
    setJoining(true);
    try {
      stopPreview();
      const res = await apiFetch<LiveTokenResponse>(`/api/v1/workshops/${id}/live/token`, {
        method: 'POST',
        body: JSON.stringify({ sessionId: status.sessionId }),
      });
      setTokenData(res);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = () => {
    setTokenData(null);
    navigate(`/workshops/${id}`);
  };

  const handleEndAll = async () => {
    await apiFetch(`/api/v1/workshops/${id}/live/end`, {
      method: 'POST',
      body: JSON.stringify({ sessionId: status.sessionId }),
    }).catch(() => undefined);
    setTokenData(null);
    navigate(`/workshops/${id}`);
  };

  return (
    <div className="kv-live-shell">
      <div className="kv-live-header">
        <div>
          <h1 style={{ margin: 0 }}>{status.sessionTitle || t('live.title')}</h1>
          <p className="kv-muted" style={{ margin: '0.2rem 0 0' }}>
            {t('live.thresholdNote', { pct: status.attendanceThresholdPct })}
          </p>
        </div>
        <Link to={`/workshops/${id}`} className="kv-btn kv-btn-secondary" onClick={stopPreview}>
          {t('live.backToWorkshop')}
        </Link>
      </div>

      {!status.canJoin ? (
        <div className="kv-card">
          <p>{t('live.notEnrolled')}</p>
        </div>
      ) : !status.configured ? (
        <div className="kv-card" role="alert">
          <p>{t('live.unconfigured')}</p>
          {fallback && (
            <a
              href={fallback}
              target="_blank"
              rel="noopener noreferrer"
              className="kv-btn kv-btn-primary"
            >
              {t('live.openFallback')}
            </a>
          )}
        </div>
      ) : !tokenData ? (
        <div className="kv-live-lobby">
          <video ref={videoRef} className="kv-live-preview" autoPlay muted playsInline />
          <div className="kv-card kv-stack">
            <h2>{t('live.lobbyTitle')}</h2>
            <p className="kv-muted">
              {t('live.thresholdNote', { pct: status.attendanceThresholdPct })}
            </p>
            <div className="kv-row">
              <button
                type="button"
                className="kv-btn kv-btn-secondary"
                onClick={() => setMicPreview((v) => !v)}
              >
                {micPreview ? (
                  <Mic size={16} aria-hidden="true" />
                ) : (
                  <MicOff size={16} aria-hidden="true" />
                )}
                <span>{micPreview ? t('live.mute') : t('live.unmute')}</span>
              </button>
              <button
                type="button"
                className="kv-btn kv-btn-secondary"
                onClick={() => setCamPreview((v) => !v)}
              >
                {camPreview ? (
                  <Video size={16} aria-hidden="true" />
                ) : (
                  <VideoOff size={16} aria-hidden="true" />
                )}
                <span>{camPreview ? t('live.camOff') : t('live.camOn')}</span>
              </button>
            </div>
            {joinError && (
              <p className="kv-tag kv-tag-mark" role="alert">
                {joinError}
              </p>
            )}
            <button
              type="button"
              className="kv-btn kv-btn-primary"
              disabled={joining}
              onClick={() => void handleJoin()}
            >
              {joining ? t('common.loading') : t('live.joinNow')}
            </button>
            {fallback && (
              <a
                href={fallback}
                target="_blank"
                rel="noopener noreferrer"
                className="kv-btn kv-btn-secondary"
              >
                {t('live.openFallback')}
              </a>
            )}
          </div>
        </div>
      ) : (
        <LiveKitRoom
          serverUrl={tokenData.serverUrl}
          token={tokenData.token}
          connect
          audio={micPreview}
          video={camPreview}
          onDisconnected={() => setTokenData(null)}
          onError={(err) => setJoinError(err.message)}
        >
          <ClassroomStage
            workshopId={id}
            sessionId={tokenData.sessionId}
            isHost={tokenData.role === 'host'}
            thresholdPct={status.attendanceThresholdPct}
            onLeave={handleLeave}
            onEndAll={() => void handleEndAll()}
          />
        </LiveKitRoom>
      )}
    </div>
  );
}
