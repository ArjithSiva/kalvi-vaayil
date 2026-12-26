import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { apiFetch } from '../lib/api.js';
import type { RecorderSession } from '../lib/audioRecorder.js';
import { formatDateTime } from '../lib/format.js';
import {
  detectSimpleLang,
  synthesizeSpeech,
  transcribeAudio,
  useLanguageStatus,
} from '../lib/language.js';
import { shouldResetAfterDelete } from '../lib/slice2.js';

interface ModelEntry {
  provider: 'groq' | 'gemini';
  id: string;
  label: string;
  isNew: boolean;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
  provider?: string | null;
  model?: string | null;
  failedOver?: boolean;
}

interface ConversationSummary {
  _id: string;
  kind: 'tutor' | 'workshop';
  title: string;
  updatedAt: string;
}

interface ConversationDetail {
  _id: string;
  title: string;
  messages: Message[];
}

export function TutorPage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [selectedModel, setSelectedModel] = useState('auto');
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [sending, setSending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingConvId, setLoadingConvId] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recorderRef = useRef<RecorderSession | null>(null);

  const langStatusQuery = useLanguageStatus();
  const canTts = Boolean(langStatusQuery.data?.enabled && langStatusQuery.data.tts);
  const canAsr = Boolean(langStatusQuery.data?.enabled && langStatusQuery.data.asr);

  const stopAudio = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingIdx(null);
  };

  const toggleListen = async (idx: number, content: string) => {
    setSpeechError(null);
    if (playingIdx === idx) {
      stopAudio();
      return;
    }
    stopAudio();
    try {
      const lang = detectSimpleLang(content);
      const res = await synthesizeSpeech(content.slice(0, 1000), lang);
      const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
      audioRef.current = audio;
      setPlayingIdx(idx);
      audio.onended = () => setPlayingIdx(null);
      audio.onerror = () => setPlayingIdx(null);
      await audio.play();
    } catch (err) {
      setPlayingIdx(null);
      setSpeechError(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const toggleMic = async () => {
    setSpeechError(null);
    if (recording && recorderRef.current) {
      setRecording(false);
      const session = recorderRef.current;
      recorderRef.current = null;
      try {
        const audioBase64 = await session.stop();
        const lang = i18n.language === 'ta' ? 'ta' : 'en';
        const res = await transcribeAudio(audioBase64, lang);
        if (res.transcript) {
          setInput((prev) => (prev ? `${prev} ${res.transcript}` : res.transcript));
        }
      } catch (err) {
        setSpeechError(err instanceof Error ? err.message : t('common.error'));
      }
      return;
    }
    try {
      const { startWavRecording } = await import('../lib/audioRecorder.js');
      recorderRef.current = await startWavRecording();
      setRecording(true);
    } catch (err) {
      setRecording(false);
      const msg =
        err instanceof Error && err.message === 'UNSUPPORTED'
          ? t('lang.micUnsupported')
          : t('lang.micDenied');
      setSpeechError(msg);
    }
  };

  const modelsQuery = useQuery({
    queryKey: ['ai-models'],
    queryFn: () => apiFetch<{ items: ModelEntry[] }>('/api/v1/ai/models'),
  });

  const historyQuery = useQuery({
    queryKey: ['ai-conversations', 'tutor'],
    queryFn: () =>
      apiFetch<{ items: ConversationSummary[] }>('/api/v1/ai/conversations?kind=tutor'),
  });

  const quotaQuery = useQuery({
    queryKey: ['ai-quota'],
    queryFn: () => apiFetch<{ limit: number; used: number }>('/api/v1/ai/quota'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/ai/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: (_res, deletedId) => {
      setHistoryError(null);
      if (shouldResetAfterDelete(conversationId, deletedId)) {
        setConversationId(undefined);
        setMessages([]);
      }
      void qc.invalidateQueries({ queryKey: ['ai-conversations', 'tutor'] });
    },
    onError: (err) => setHistoryError(err instanceof Error ? err.message : t('common.error')),
  });

  const startNewChat = () => {
    if (sending) return;
    setConversationId(undefined);
    setMessages([]);
    setHistoryError(null);
    setHistoryOpen(false);
  };

  const openConversation = async (id: string) => {
    if (sending) return;
    setHistoryError(null);
    setLoadingConvId(id);
    try {
      const detail = await apiFetch<ConversationDetail>(`/api/v1/ai/conversations/${id}`);
      setConversationId(detail._id);
      setMessages(detail.messages ?? []);
      setHistoryOpen(false);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setLoadingConvId(null);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setInput('');
    setSending(true);
    try {
      const [provider, model] =
        selectedModel === 'auto' ? [undefined, undefined] : selectedModel.split('::');
      const res = await apiFetch<{
        conversationId?: string;
        reply: string;
        provider: string | null;
        model: string | null;
        failedOver: boolean;
      }>('/api/v1/ai/tutor', {
        method: 'POST',
        body: JSON.stringify({ message: text, conversationId, provider, model }),
      });
      if (res.conversationId) setConversationId(res.conversationId);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.reply,
          provider: res.provider,
          model: res.model,
          failedOver: res.failedOver,
        },
      ]);
      void qc.invalidateQueries({ queryKey: ['ai-conversations', 'tutor'] });
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: err instanceof Error ? err.message : t('common.error') },
      ]);
    } finally {
      setSending(false);
      void qc.invalidateQueries({ queryKey: ['ai-quota'] });
    }
  };

  const conversations = historyQuery.data?.items ?? [];

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <AnimatedContent distance={12}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <h1>{t('tutor.title')}</h1>
            <p className="kv-muted">{t('tutor.subtitle')}</p>
            {quotaQuery.data && (
              <p className="kv-muted">
                {t('tutor.quota', {
                  left: Math.max(0, quotaQuery.data.limit - quotaQuery.data.used),
                  limit: quotaQuery.data.limit,
                })}
              </p>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="kv-input"
              style={{ width: 'auto', minWidth: 200 }}
              aria-label="AI model"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
            >
              <option value="auto">{t('tutor.modelAuto')}</option>
              {(modelsQuery.data?.items ?? []).map((m) => (
                <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                  {`${m.provider} — ${m.label}${m.isNew ? ' (New)' : ''}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="kv-btn kv-btn-secondary"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((cur) => !cur)}
            >
              {t('tutor.history.toggle')} ({conversations.length})
            </button>
            <button
              type="button"
              className="kv-btn kv-btn-secondary"
              disabled={sending}
              onClick={startNewChat}
            >
              {t('tutor.history.new')}
            </button>
          </div>
        </div>
      </AnimatedContent>

      <hr className="stylus-rule" />

      {historyOpen && (
        <section
          className="kv-hero-leaf"
          style={{ marginBottom: '1rem', borderLeftColor: 'var(--kv-cord)' }}
        >
          <h2 style={{ marginTop: 0 }}>{t('tutor.history.title')}</h2>
          {historyError && (
            <p className="kv-tag kv-tag-mark" role="alert" style={{ marginBottom: '0.6rem' }}>
              {historyError}
            </p>
          )}
          {historyQuery.isLoading ? (
            <p className="kv-muted">{t('common.loading')}</p>
          ) : conversations.length === 0 ? (
            <p className="kv-muted" style={{ marginBottom: 0 }}>
              {t('tutor.history.empty')}
            </p>
          ) : (
            <div className="cord-list">
              {conversations.map((conv) => {
                const isActive = conv._id === conversationId;
                return (
                  <div
                    key={conv._id}
                    className="cord-item"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <button
                      type="button"
                      disabled={sending || loadingConvId === conv._id}
                      onClick={() => void openConversation(conv._id)}
                      style={{
                        flex: '1 1 200px',
                        minWidth: 0,
                        textAlign: 'left',
                        background: isActive ? 'var(--kv-accent-soft)' : 'transparent',
                        border: isActive ? '1px solid var(--kv-accent)' : '1px solid transparent',
                        borderRadius: 'var(--kv-radius-sm)',
                        padding: '0.45rem 0.6rem',
                        cursor: sending ? 'not-allowed' : 'pointer',
                        color: 'var(--kv-ink)',
                        overflowWrap: 'break-word',
                      }}
                    >
                      <div style={{ fontWeight: 600, overflowWrap: 'break-word' }}>
                        {conv.title || t('tutor.history.untitled')}
                      </div>
                      <div className="kv-muted" style={{ fontSize: '0.8rem' }}>
                        {formatDateTime(conv.updatedAt, i18n.language)}
                      </div>
                    </button>
                    <button
                      type="button"
                      className="kv-btn kv-btn-mark"
                      style={{ minHeight: 36, padding: '0 0.7rem', flexShrink: 0 }}
                      disabled={sending || deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(conv._id)}
                    >
                      {t('tutor.history.delete')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <div
        style={{
          background: 'var(--kv-surface)',
          border: '1px solid var(--kv-line)',
          padding: '1.25rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.9rem',
          minHeight: 320,
        }}
      >
        {messages.length === 0 ? (
          <p className="kv-muted">{t('tutor.empty')}</p>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              style={{
                alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                padding: '0.75rem 1rem',
                borderRadius: 'var(--kv-radius-md)',
                background: m.role === 'user' ? 'var(--kv-accent)' : 'var(--kv-surface-alt)',
                color: m.role === 'user' ? 'var(--kv-accent-ink)' : 'var(--kv-ink)',
                borderLeft: m.role === 'assistant' ? '3px solid var(--kv-accent)' : undefined,
                overflowWrap: 'break-word',
              }}
            >
              <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
              {m.role === 'assistant' && m.provider && (
                <small className="kv-muted" style={{ display: 'block', marginTop: '0.35rem' }}>
                  {`${m.provider} / ${m.model ?? ''}`}
                  {m.failedOver ? ` — ${t('tutor.backupUsed')}` : ''}
                </small>
              )}
              {m.role === 'assistant' && canTts && (
                <div style={{ marginTop: '0.45rem' }}>
                  <button
                    type="button"
                    className="kv-btn kv-btn-secondary"
                    style={{ minHeight: 32, padding: '0 0.6rem', fontSize: '0.82rem' }}
                    onClick={() => void toggleListen(idx, m.content)}
                  >
                    {playingIdx === idx ? (
                      <VolumeX size={14} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Volume2 size={14} strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{playingIdx === idx ? t('lang.stopAudio') : t('lang.listen')}</span>
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={onSubmit}
        style={{ display: 'flex', gap: '0.65rem', marginTop: '0.9rem', flexWrap: 'wrap' }}
      >
        <input
          className="kv-input"
          style={{ flex: 1, minWidth: 220 }}
          placeholder={t('tutor.placeholder')}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        {canAsr && (
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            aria-label={recording ? t('lang.listening') : t('lang.speak')}
            onClick={() => void toggleMic()}
            style={
              recording ? { borderColor: 'var(--kv-mark)', color: 'var(--kv-mark)' } : undefined
            }
          >
            {recording ? (
              <MicOff size={18} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Mic size={18} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{recording ? t('lang.listening') : t('lang.speak')}</span>
          </button>
        )}
        <button type="submit" disabled={sending} className="kv-btn kv-btn-primary">
          {sending ? t('common.loading') : t('tutor.send')}
        </button>
      </form>
      {speechError && (
        <p className="kv-tag kv-tag-mark" role="alert" style={{ marginTop: '0.5rem' }}>
          {speechError}
        </p>
      )}
      <p className="kv-muted" style={{ fontSize: '0.85rem', marginTop: '0.5rem' }}>
        {t('tutor.note')}
      </p>
    </div>
  );
}
