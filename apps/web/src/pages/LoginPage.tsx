import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { AuthResponse } from '@kalvi/contracts';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { PasswordInput } from '../components/PasswordInput.js';

export function LoginPage() {
  const { t } = useTranslation();
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<AuthResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSession(res);
      navigate(from, { replace: true, viewTransition: true });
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
          data-autofill="allow"
          onSubmit={onSubmit}
          style={{
            background: 'var(--kv-surface)',
            border: '1px solid var(--kv-line)',
            borderTop: '4px solid var(--kv-accent)',
            padding: '1.75rem',
          }}
        >
          <h1>{t('auth.loginTitle')}</h1>
          <p className="kv-muted">{t('auth.loginSubtitle')}</p>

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
              htmlFor="email"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('auth.email')}
            </label>
            <input
              id="email"
              className="kv-input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label
              htmlFor="password"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('auth.password')}
            </label>
            <PasswordInput
              allowAutofill
              id="password"
              className="kv-input"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="kv-btn kv-btn-primary"
            style={{ width: '100%' }}
          >
            {submitting ? t('common.loading') : t('auth.login')}
          </button>

          <hr className="stylus-rule" />
          <p className="kv-muted" style={{ textAlign: 'center', margin: 0 }}>
            {t('auth.noAccount')}{' '}
            <Link to="/register" viewTransition>
              {t('auth.register')}
            </Link>
          </p>
        </form>
      </div>
    </AnimatedContent>
  );
}
