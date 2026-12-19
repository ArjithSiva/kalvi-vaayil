import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { useAuthModal } from '../lib/authModalContext.js';

interface WorkshopItem {
  _id: string;
  title: string;
  description: string;
  mode: 'online' | 'physical' | 'hybrid';
  capacity: number;
  confirmedCount: number;
  topics: string[];
}

export function DiscoverPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { openAuth } = useAuthModal();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState('');
  const [selected, setSelected] = useState<WorkshopItem | null>(null);
  const [popupNotice, setPopupNotice] = useState<string | null>(null);
  const deferredSearch = useDeferredValue(search);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selected && !dialog.open) {
      setPopupNotice(null);
      dialog.showModal();
    } else if (!selected && dialog.open) {
      dialog.close();
    }
  }, [selected]);

  const query = useQuery({
    queryKey: ['workshops', { status: 'published', search: deferredSearch, mode }],
    queryFn: () => {
      const params = new URLSearchParams({ status: 'published', limit: '40' });
      if (deferredSearch.trim()) params.set('search', deferredSearch.trim());
      if (mode) params.set('mode', mode);
      return apiFetch<{ items: WorkshopItem[]; total: number }>(
        `/api/v1/workshops?${params.toString()}`,
      );
    },
    placeholderData: keepPreviousData,
  });

  const registerMutation = useMutation({
    mutationFn: (w: WorkshopItem) =>
      apiFetch<{ status: string; position?: number }>(`/api/v1/registrations/workshops/${w._id}`, {
        method: 'POST',
        body: JSON.stringify({ mode: w.mode === 'hybrid' ? 'both' : w.mode }),
      }),
    onSuccess: (res) => {
      setPopupNotice(
        res.status === 'waitlisted'
          ? t('workshop.waitlisted', { position: res.position ?? 1 })
          : t('workshop.registered'),
      );
      void qc.invalidateQueries({ queryKey: ['workshops'] });
      void qc.invalidateQueries({ queryKey: ['registrations', 'me'] });
    },
    onError: (err) => setPopupNotice(err instanceof Error ? err.message : t('common.error')),
  });

  return (
    <div>
      <AnimatedContent distance={12} durationMs={280}>
        {!user && (
          <div style={{ marginBottom: '0.75rem' }}>
            <Link to="/" viewTransition className="kv-muted">
              ← {t('home.backHome')}
            </Link>
          </div>
        )}
        <h1>{t('nav.discover')}</h1>
        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
          <input
            className="kv-input"
            style={{ flex: 1, minWidth: 220 }}
            type="search"
            placeholder={t('common.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="kv-input"
            style={{ width: 170 }}
            aria-label={t('workshop.mode')}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="">{t('common.all')}</option>
            <option value="online">{t('workshop.mode.online')}</option>
            <option value="physical">{t('workshop.mode.physical')}</option>
            <option value="hybrid">{t('workshop.mode.hybrid')}</option>
          </select>
        </div>
      </AnimatedContent>

      <hr className="stylus-rule" />

      {query.isLoading ? (
        <Skeleton rows={5} />
      ) : query.data && query.data.items.length > 0 ? (
        <div className="cord-list">
          {query.data.items.map((w, i) => {
            const seatsLeft = Math.max(0, w.capacity - w.confirmedCount);
            return (
              <AnimatedContent key={w._id} distance={14} delayMs={Math.min(i * 45, 225)}>
                <article
                  className="cord-item kv-hero-leaf"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setSelected(w)}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                    }}
                  >
                    <span className="kv-tag">{t(`workshop.mode.${w.mode}`)}</span>
                    <span
                      className={seatsLeft === 0 ? 'kv-tag kv-tag-mark' : 'kv-muted'}
                      style={{ fontSize: '0.9rem' }}
                    >
                      {seatsLeft === 0
                        ? t('workshop.full')
                        : t('workshop.seatsLeft', { count: seatsLeft })}
                    </span>
                  </div>
                  <h2 style={{ marginTop: '0.5rem' }}>{w.title}</h2>
                  {w.description && <p className="kv-muted">{w.description}</p>}
                  <button
                    type="button"
                    className="kv-btn kv-btn-primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelected(w);
                    }}
                  >
                    {t('workshop.register')}
                  </button>
                </article>
              </AnimatedContent>
            );
          })}
        </div>
      ) : (
        <p className="kv-muted">{t('workshop.none')}</p>
      )}

      {/* Course Register Popup */}
      <dialog
        ref={dialogRef}
        onCancel={(e) => {
          e.preventDefault();
          setSelected(null);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) setSelected(null);
        }}
        style={{
          width: 'min(480px, calc(100vw - 24px))',
          padding: 0,
          border: '1px solid var(--kv-line)',
          borderTop: '4px solid var(--kv-accent)',
          borderRadius: 'var(--kv-radius-md)',
          background: 'var(--kv-surface)',
          color: 'var(--kv-ink)',
        }}
      >
        {selected && (
          <div style={{ padding: '1.5rem' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '0.75rem',
              }}
            >
              <span className="kv-tag">{t(`workshop.mode.${selected.mode}`)}</span>
              <button
                type="button"
                className="kv-btn kv-btn-secondary"
                aria-label={t('auth.close')}
                onClick={() => setSelected(null)}
                style={{ padding: '0 0.65rem', minHeight: 36 }}
              >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            <h2 style={{ marginTop: '0.75rem' }}>{selected.title}</h2>
            {selected.description && <p className="kv-muted">{selected.description}</p>}
            {popupNotice && (
              <p className="kv-tag" role="status" style={{ marginBottom: '0.75rem' }}>
                {popupNotice}
              </p>
            )}
            {!user && (
              <p className="kv-muted" style={{ fontSize: '0.92rem' }}>
                {t('auth.enrollPrompt')}
              </p>
            )}

            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginTop: '1rem' }}>
              {user ? (
                <button
                  type="button"
                  className="kv-btn kv-btn-primary"
                  disabled={registerMutation.isPending}
                  onClick={() => registerMutation.mutate(selected)}
                >
                  {registerMutation.isPending ? t('common.loading') : t('workshop.register')}
                </button>
              ) : (
                <button
                  type="button"
                  className="kv-btn kv-btn-primary"
                  onClick={() => {
                    setSelected(null);
                    openAuth('register');
                  }}
                >
                  {t('auth.signInOrRegister')}
                </button>
              )}
              <Link
                to={`/workshops/${selected._id}`}
                viewTransition
                className="kv-btn kv-btn-secondary"
                onClick={() => setSelected(null)}
              >
                {t('workshop.viewDetails')}
              </Link>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
