import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AuthResponse } from '@kalvi/contracts';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { useAuthModal } from '../lib/authModalContext.js';
import { PasswordInput } from './PasswordInput.js';

export function AuthModal() {
  const { t, i18n } = useTranslation();
  const { user, setSession } = useAuth();
  const { isOpen, tab, setTab, closeAuth } = useAuthModal();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [requestOrganizer, setRequestOrganizer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user && isOpen) {
      closeAuth();
    }
  }, [user, isOpen, closeAuth]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const path = tab === 'login' ? '/api/v1/auth/login' : '/api/v1/auth/register';
      const body =
        tab === 'login'
          ? { email, password }
          : {
              name,
              email,
              password,
              requestOrganizer,
              language: i18n.language === 'ta' ? 'ta' : 'en',
            };
      const res = await apiFetch<AuthResponse>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setSession(res);
      closeAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        closeAuth();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) closeAuth();
      }}
      style={{
        width: 'min(440px, calc(100vw - 24px))',
        padding: 0,
        border: '1px solid var(--kv-line)',
        borderTop: '4px solid var(--kv-accent)',
        borderRadius: 'var(--kv-radius-md)',
        background: 'var(--kv-surface)',
        color: 'var(--kv-ink)',
      }}
    >
      <div style={{ padding: '1.5rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <h2 style={{ margin: 0 }}>{t('app.name')}</h2>
          <button
            type="button"
            className="kv-btn kv-btn-secondary"
            onClick={closeAuth}
            aria-label={t('auth.close')}
            style={{ padding: '0 0.65rem', minHeight: 38 }}
          >
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={closeAuth}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            marginTop: '0.35rem',
            color: 'var(--kv-muted)',
            fontSize: '0.9rem',
            cursor: 'pointer',
            textDecoration: 'underline',
          }}
        >
          {t('home.viewHeroHint')}
        </button>

        <div style={{ display: 'flex', gap: '0.5rem', margin: '1rem 0' }} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'login'}
            className={`kv-btn ${tab === 'login' ? 'kv-btn-primary' : 'kv-btn-secondary'}`}
            style={{ flex: 1 }}
            onClick={() => {
              setTab('login');
              setError(null);
            }}
          >
            {t('auth.login')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'register'}
            className={`kv-btn ${tab === 'register' ? 'kv-btn-primary' : 'kv-btn-secondary'}`}
            style={{ flex: 1 }}
            onClick={() => {
              setTab('register');
              setError(null);
            }}
          >
            {t('auth.register')}
          </button>
        </div>

        {error && (
          <p
            className="kv-tag kv-tag-mark"
            role="alert"
            style={{ display: 'block', marginBottom: '0.75rem' }}
          >
            {error}
          </p>
        )}

        <form
          data-autofill={tab === 'login' ? 'allow' : undefined}
          onSubmit={onSubmit}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
        >
          {tab === 'register' && (
            <div>
              <label
                htmlFor="modal-name"
                style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}
              >
                {t('auth.name')}
              </label>
              <input
                id="modal-name"
                className="kv-input"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}

          <div>
            <label
              htmlFor="modal-email"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}
            >
              {t('auth.email')}
            </label>
            <input
              id="modal-email"
              className="kv-input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="modal-password"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}
            >
              {t('auth.password')}
            </label>
            <PasswordInput
              allowAutofill={tab === 'login'}
              id="modal-password"
              className="kv-input"
              minLength={tab === 'register' ? 8 : 1}
              autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {tab === 'register' && (
            <label
              style={{
                display: 'flex',
                gap: '0.5rem',
                alignItems: 'center',
                cursor: 'pointer',
                fontSize: '0.9rem',
              }}
            >
              <input
                type="checkbox"
                checked={requestOrganizer}
                onChange={(e) => setRequestOrganizer(e.target.checked)}
              />
              <span>{t('auth.requestOrganizer')}</span>
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="kv-btn kv-btn-primary"
            style={{ width: '100%' }}
          >
            {submitting
              ? t('common.loading')
              : tab === 'login'
                ? t('auth.login')
                : t('auth.register')}
          </button>
        </form>
      </div>
    </dialog>
  );
}
