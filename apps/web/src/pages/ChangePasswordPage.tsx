import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { AuthTokens } from '@kalvi/contracts';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { apiFetch, setTokens } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';

export function ChangePasswordPage() {
  const { t } = useTranslation();
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const forced = Boolean(user?.mustChangePassword);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword !== confirmPassword) {
      setError(t('password.change.mismatch'));
      return;
    }

    setSubmitting(true);
    try {
      const tokens = await apiFetch<AuthTokens>('/api/v1/auth/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setTokens(tokens.accessToken, tokens.refreshToken);
      await refreshUser();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(t('password.change.saved'));
      if (forced) {
        navigate('/', { replace: true, viewTransition: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatedContent distance={16} durationMs={300}>
      <div style={{ maxWidth: 460, margin: '1rem auto' }}>
        {!forced && (
          <div style={{ marginBottom: '0.75rem' }}>
            <Link to="/settings" viewTransition className="kv-muted">
              ← {t('nav.settings')}
            </Link>
          </div>
        )}

        <form
          onSubmit={onSubmit}
          style={{
            background: 'var(--kv-surface)',
            border: '1px solid var(--kv-line)',
            borderTop: `4px solid ${forced ? 'var(--kv-mark)' : 'var(--kv-accent)'}`,
            padding: '1.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.9rem',
          }}
        >
          <h1>{forced ? t('password.change.requiredTitle') : t('password.change.title')}</h1>
          {forced && <p className="kv-muted">{t('password.change.requiredHint')}</p>}

          {error && (
            <p className="kv-tag kv-tag-mark" role="alert" style={{ display: 'block' }}>
              {error}
            </p>
          )}
          {notice && (
            <p className="kv-tag" role="status" style={{ display: 'block' }}>
              {notice}
            </p>
          )}

          <div>
            <label
              htmlFor="cp-current"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('password.change.current')}
            </label>
            <input
              id="cp-current"
              className="kv-input"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="cp-new"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('password.change.new')}
            </label>
            <input
              id="cp-new"
              className="kv-input"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <p className="kv-muted" style={{ margin: '0.3rem 0 0', fontSize: '0.85rem' }}>
              {t('auth.passwordHint')}
            </p>
          </div>

          <div>
            <label
              htmlFor="cp-confirm"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('password.change.confirm')}
            </label>
            <input
              id="cp-confirm"
              className="kv-input"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>

          <button
            type="submit"
            className="kv-btn kv-btn-primary"
            disabled={submitting}
            style={{ width: '100%' }}
          >
            {submitting ? t('common.loading') : t('password.change.submit')}
          </button>
        </form>
      </div>
    </AnimatedContent>
  );
}
