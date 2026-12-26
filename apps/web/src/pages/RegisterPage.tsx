import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { AuthResponse } from '@kalvi/contracts';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { PasswordInput } from '../components/PasswordInput.js';

export function RegisterPage() {
  const { t, i18n } = useTranslation();
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [requestOrganizer, setRequestOrganizer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<AuthResponse>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          requestOrganizer,
          language: i18n.language === 'ta' ? 'ta' : 'en',
        }),
      });
      setSession(res);
      navigate('/', { viewTransition: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatedContent distance={16} durationMs={300}>
      <div style={{ maxWidth: 440, margin: '1rem auto' }}>
        <div style={{ marginBottom: '0.75rem' }}>
          <Link to="/" viewTransition className="kv-muted">
            ← {t('home.backHome')}
          </Link>
        </div>
        <form
          onSubmit={onSubmit}
          style={{
            background: 'var(--kv-surface)',
            border: '1px solid var(--kv-line)',
            borderTop: '4px solid var(--kv-accent)',
            padding: '1.75rem',
          }}
        >
          <h1>{t('auth.registerTitle')}</h1>
          <p className="kv-muted">{t('auth.registerSubtitle')}</p>

          {error && (
            <p
              className="kv-tag kv-tag-mark"
              role="alert"
              style={{ display: 'block', marginBottom: '0.75rem' }}
            >
              {error}
            </p>
          )}

          <div style={{ marginBottom: '0.9rem' }}>
            <label
              htmlFor="reg-name"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('auth.name')}
            </label>
            <input
              id="reg-name"
              className="kv-input"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div style={{ marginBottom: '0.9rem' }}>
            <label
              htmlFor="reg-email"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('auth.email')}
            </label>
            <input
              id="reg-email"
              className="kv-input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div style={{ marginBottom: '0.9rem' }}>
            <label
              htmlFor="reg-pass"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('auth.password')}
            </label>
            <PasswordInput
              id="reg-pass"
              className="kv-input"
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <label
            style={{
              display: 'flex',
              gap: '0.5rem',
              alignItems: 'center',
              marginBottom: '1.25rem',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={requestOrganizer}
              onChange={(e) => setRequestOrganizer(e.target.checked)}
            />
            <span>{t('auth.requestOrganizer')}</span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="kv-btn kv-btn-primary"
            style={{ width: '100%' }}
          >
            {submitting ? t('common.loading') : t('auth.register')}
          </button>

          <hr className="stylus-rule" />
          <p className="kv-muted" style={{ textAlign: 'center', margin: 0 }}>
            {t('auth.hasAccount')}{' '}
            <Link to="/login" viewTransition>
              {t('auth.login')}
            </Link>
          </p>
        </form>
      </div>
    </AnimatedContent>
  );
}
