import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ThumbsUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { Skeleton } from '../components/Skeleton.js';
import { TranslateToggle } from '../components/TranslateToggle.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';

interface PostItem {
  _id: string;
  content: string;
  type: string;
  helpfulUserIds: string[];
  authorId?: { name: string };
  createdAt: string;
}

export function CommunityPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [content, setContent] = useState('');
  const [translatedPosts, setTranslatedPosts] = useState<Record<string, string>>({});

  const postsQuery = useQuery({
    queryKey: ['community', 'posts'],
    queryFn: () => apiFetch<{ items: PostItem[] }>('/api/v1/community/posts'),
  });

  const createMutation = useMutation({
    mutationFn: (text: string) =>
      apiFetch('/api/v1/community/posts', {
        method: 'POST',
        body: JSON.stringify({ content: text, type: 'question' }),
      }),
    onSuccess: () => {
      setContent('');
      void qc.invalidateQueries({ queryKey: ['community', 'posts'] });
    },
  });

  const helpfulMutation = useMutation({
    mutationFn: (postId: string) =>
      apiFetch(`/api/v1/community/posts/${postId}/helpful`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['community', 'posts'] }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    createMutation.mutate(content.trim());
  };

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <AnimatedContent distance={12}>
        <h1>{t('community.title')}</h1>
        <p className="kv-muted">{t('community.subtitle')}</p>
      </AnimatedContent>

      {user && (
        <form
          onSubmit={onSubmit}
          style={{ display: 'flex', gap: '0.65rem', margin: '1rem 0', flexWrap: 'wrap' }}
        >
          <input
            className="kv-input"
            style={{ flex: 1, minWidth: 220 }}
            placeholder={t('community.placeholder')}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="kv-btn kv-btn-primary"
          >
            {t('community.newPost')}
          </button>
        </form>
      )}

      <hr className="stylus-rule" />

      {postsQuery.isLoading ? (
        <Skeleton rows={4} />
      ) : postsQuery.data && postsQuery.data.items.length > 0 ? (
        <div className="cord-list">
          {postsQuery.data.items.map((post, i) => (
            <AnimatedContent key={post._id} distance={12} delayMs={Math.min(i * 45, 225)}>
              <article className="cord-item kv-hero-leaf">
                <p style={{ marginBottom: '0.5rem' }}>
                  {translatedPosts[post._id] ?? post.content}
                </p>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <small className="kv-muted">{post.authorId?.name ?? ''}</small>
                    <TranslateToggle
                      text={post.content}
                      onTranslated={(tr) =>
                        setTranslatedPosts((prev) => {
                          const next = { ...prev };
                          if (tr) next[post._id] = tr;
                          else delete next[post._id];
                          return next;
                        })
                      }
                    />
                  </div>
                  <button
                    type="button"
                    className="kv-btn kv-btn-secondary"
                    disabled={!user}
                    onClick={() => helpfulMutation.mutate(post._id)}
                    style={{ minHeight: 36, padding: '0 0.75rem' }}
                  >
                    <ThumbsUp size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span>{`${t('community.helpful')} (${post.helpfulUserIds.length})`}</span>
                  </button>
                </div>
              </article>
            </AnimatedContent>
          ))}
        </div>
      ) : (
        <p className="kv-muted">{t('community.empty')}</p>
      )}
    </div>
  );
}
