import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquare, Pin, ThumbsUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Skeleton } from '../components/Skeleton.js';
import { TranslateToggle } from '../components/TranslateToggle.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';

interface Post {
  _id: string;
  content: string;
  type: string;
  pinned?: boolean;
  acceptedAnswerId?: string | null;
  helpfulCount: number;
  helpfulByMe: boolean;
  replyCount?: number;
  authorId?: { _id: string; name: string };
}

interface Board {
  _id: string;
  title: string;
}

const API = '/api/v1/community';

export function CommunityPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const board = params.get('workshop') ?? '';
  const [content, setContent] = useState('');
  const [announce, setAnnounce] = useState(false);
  const [error, setError] = useState('');

  const boards = useQuery({
    queryKey: ['community', 'boards'],
    queryFn: () => apiFetch<{ items: Board[] }>(`${API}/boards`),
  });
  const posts = useQuery({
    queryKey: ['community', 'posts', board],
    queryFn: () =>
      apiFetch<{ canManage: boolean; items: Post[] }>(
        `${API}/posts${board ? `?workshopId=${board}` : ''}`,
      ),
  });
  const canManage = Boolean(posts.data?.canManage);

  const create = useMutation({
    mutationFn: () =>
      apiFetch(`${API}/posts`, {
        method: 'POST',
        body: JSON.stringify({
          content: content.trim(),
          type: announce && canManage ? 'announcement' : 'question',
          ...(board ? { workshopId: board } : {}),
        }),
      }),
    onSuccess: () => {
      setContent('');
      setError('');
      void qc.invalidateQueries({ queryKey: ['community'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('common.error')),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (content.trim().length > 1) create.mutate();
  };

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <h1>{t('community.title')}</h1>
      <p className="kv-muted">{t('community.subtitle')}</p>

      <label className="kv-stack">
        <strong>{t('community.board')}</strong>
        <select
          className="kv-input"
          value={board}
          onChange={(e) => setParams(e.target.value ? { workshop: e.target.value } : {})}
        >
          <option value="">{t('community.general')}</option>
          {boards.data?.items.map((b) => (
            <option key={b._id} value={b._id}>
              {b.title}
            </option>
          ))}
        </select>
      </label>

      <form onSubmit={submit} className="kv-stack" style={{ margin: '1rem 0' }}>
        <textarea
          className="kv-input"
          rows={2}
          aria-label={t('community.placeholder')}
          placeholder={t('community.placeholder')}
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
        <div className="kv-row" style={{ justifyContent: 'space-between' }}>
          {canManage ? (
            <label className="kv-row">
              <input
                type="checkbox"
                checked={announce}
                onChange={(e) => setAnnounce(e.target.checked)}
              />
              {t('community.asAnnouncement')}
            </label>
          ) : (
            <span />
          )}
          <button type="submit" disabled={create.isPending} className="kv-btn kv-btn-primary">
            {t('community.newPost')}
          </button>
        </div>
        {error && (
          <p className="kv-tag kv-tag-mark" role="alert">
            {error}
          </p>
        )}
      </form>

      {posts.isLoading ? (
        <Skeleton rows={4} />
      ) : posts.error ? (
        <p role="alert">{posts.error.message}</p>
      ) : posts.data?.items.length ? (
        <div className="cord-list">
          {posts.data.items.map((post) => (
            <PostCard key={post._id} post={post} canManage={canManage} />
          ))}
        </div>
      ) : (
        <p className="kv-muted">{t('community.empty')}</p>
      )}
    </div>
  );
}

function PostCard({
  post,
  canManage,
  question,
}: {
  post: Post;
  canManage: boolean;
  /** Set when this card is an answer. */
  question?: Post;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reply, setReply] = useState('');
  const [translated, setTranslated] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const mine = post.authorId?._id === user?.id;
  const accepted = question?.acceptedAnswerId === post._id;

  const replies = useQuery({
    queryKey: ['community', 'replies', post._id],
    queryFn: () => apiFetch<{ items: Post[] }>(`${API}/posts/${post._id}/replies`),
    enabled: open,
  });
  const act = useMutation({
    mutationFn: ({ path, method = 'POST', body }: ActionInput) =>
      apiFetch(`${API}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['community'] }),
    onError: (err) => setNote(err instanceof Error ? err.message : t('common.error')),
  });

  const sendReply = (e: FormEvent) => {
    e.preventDefault();
    if (reply.trim().length < 2) return;
    act.mutate(
      { path: '/posts', body: { parentPostId: post._id, content: reply.trim() } },
      { onSuccess: () => setReply('') },
    );
  };

  const report = () => {
    const reason = window.prompt(t('community.reportReason'));
    if (reason && reason.trim().length > 2) {
      act.mutate(
        { path: `/posts/${post._id}/report`, body: { reason: reason.trim() } },
        { onSuccess: () => setNote(t('community.reported')) },
      );
    }
  };

  return (
    <article className={question ? 'kv-card' : 'cord-item kv-hero-leaf'}>
      <div className="kv-row">
        {post.pinned && (
          <span className="kv-tag">
            <Pin size={13} aria-hidden="true" /> {t('community.pinned')}
          </span>
        )}
        {post.type === 'announcement' && (
          <span className="kv-tag kv-tag-mark">{t('community.announcement')}</span>
        )}
        {accepted && (
          <span className="kv-tag">
            <Check size={13} aria-hidden="true" /> {t('community.accepted')}
          </span>
        )}
      </div>
      <p style={{ whiteSpace: 'pre-wrap' }}>{translated ?? post.content}</p>
      <div className="kv-row">
        <small className="kv-muted">{post.authorId?.name ?? ''}</small>
        <TranslateToggle text={post.content} onTranslated={(tr) => setTranslated(tr || null)} />
      </div>
      <div className="kv-row">
        <button
          type="button"
          className={`kv-btn ${post.helpfulByMe ? 'kv-btn-primary' : 'kv-btn-secondary'}`}
          aria-pressed={post.helpfulByMe}
          onClick={() => act.mutate({ path: `/posts/${post._id}/helpful` })}
        >
          <ThumbsUp size={15} aria-hidden="true" />
          <span>{`${t('community.helpful')} (${post.helpfulCount})`}</span>
        </button>
        {!question && (
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <MessageSquare size={15} aria-hidden="true" />
            <span>{t('community.answers', { count: post.replyCount ?? 0 })}</span>
          </button>
        )}
        {question && (canManage || question.authorId?._id === user?.id) && !accepted && (
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            onClick={() =>
              act.mutate({
                path: `/posts/${question._id}/accept`,
                body: { answerPostId: post._id },
              })
            }
          >
            {t('community.accept')}
          </button>
        )}
        {!question && canManage && (
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            onClick={() => act.mutate({ path: `/posts/${post._id}/pin` })}
          >
            {post.pinned ? t('community.unpin') : t('community.pin')}
          </button>
        )}
        {(mine || canManage) && (
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            onClick={() =>
              window.confirm(t('common.confirmDelete')) &&
              act.mutate({ path: `/posts/${post._id}`, method: 'DELETE' })
            }
          >
            {t('community.delete')}
          </button>
        )}
        {!mine && (
          <button type="button" className="kv-btn kv-btn-secondary" onClick={report}>
            {t('community.report')}
          </button>
        )}
      </div>
      {note && (
        <p className="kv-tag" role="status">
          {note}
        </p>
      )}

      {open && (
        <div className="kv-stack" style={{ marginTop: '0.75rem' }}>
          {replies.data?.items.map((r) => (
            <PostCard key={r._id} post={r} canManage={canManage} question={post} />
          ))}
          <form className="kv-row" onSubmit={sendReply}>
            <input
              className="kv-input"
              style={{ flex: '1 1 200px' }}
              aria-label={t('community.writeAnswer')}
              placeholder={t('community.writeAnswer')}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
            <button type="submit" className="kv-btn kv-btn-primary" disabled={act.isPending}>
              {t('community.send')}
            </button>
          </form>
        </div>
      )}
    </article>
  );
}

interface ActionInput {
  path: string;
  method?: string;
  body?: Record<string, unknown>;
}
