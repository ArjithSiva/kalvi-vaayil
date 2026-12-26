import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { apiFetch } from '../lib/api.js';
import { PasswordInput } from '../components/PasswordInput.js';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setStatus(t('auth.resetSent'));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : t('common.error'));
    }
  };

  return (
    <AnimatedContent distance={14}>
      <div style={{ maxWidth: 420, margin: '2rem auto' }}>
        <Link to="/login" viewTransition className="kv-muted">{`← ${t('auth.login')}`}</Link>
        <h1 style={{ marginTop: '0.75rem' }}>{t('auth.forgotPassword')}</h1>
        {status && (
          <p className="kv-tag" role="status">
            {status}
          </p>
        )}
        <form
          onSubmit={onSubmit}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '0.75rem' }}
        >
          <input
            className="kv-input"
            type="email"
            required
            placeholder={t('auth.email')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button type="submit" className="kv-btn kv-btn-primary">
            {t('common.save')}
          </button>
        </form>
      </div>
    </AnimatedContent>
  );
}

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [newPassword, setNewPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      setStatus(t('common.success'));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : t('common.error'));
    }
  };

  return (
    <AnimatedContent distance={14}>
      <div style={{ maxWidth: 420, margin: '2rem auto' }}>
        <h1>{t('auth.resetPassword')}</h1>
        {status && (
          <p className="kv-tag" role="status">
            {status}
          </p>
        )}
        <form
          onSubmit={onSubmit}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '0.75rem' }}
        >
          <PasswordInput
            className="kv-input"
            minLength={8}
            required
            placeholder={t('auth.password')}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <button type="submit" className="kv-btn kv-btn-primary">
            {t('common.save')}
          </button>
        </form>
        <p style={{ marginTop: '1rem' }}>
          <Link to="/login" viewTransition>
            {t('auth.login')}
          </Link>
        </p>
      </div>
    </AnimatedContent>
  );
}

export function VerifyEmailPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [status, setStatus] = useState<'pending' | 'ok' | 'error'>('pending');

  useEffect(() => {
    if (!token) {
      setStatus('error');
      return;
    }
    void apiFetch('/api/v1/auth/verify-email/confirm', {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
      .then(() => setStatus('ok'))
      .catch(() => setStatus('error'));
  }, [token]);

  return (
    <AnimatedContent distance={14}>
      <div
        style={{ maxWidth: 480, margin: '2rem auto', textAlign: 'center' }}
        className="kv-hero-leaf"
      >
        <h1>{t('settings.verifyBanner')}</h1>
        <p className={status === 'ok' ? 'kv-tag' : 'kv-muted'}>
          {status === 'pending'
            ? t('common.loading')
            : status === 'ok'
              ? t('common.success')
              : t('common.error')}
        </p>
        <div style={{ marginTop: '1rem' }}>
          <Link to="/" viewTransition className="kv-btn kv-btn-primary">
            {t('home.backHome')}
          </Link>
        </div>
      </div>
    </AnimatedContent>
  );
}
