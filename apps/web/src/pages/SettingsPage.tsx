import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { UserPublic } from '@kalvi/contracts';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { apiFetch, saveCachedUser } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { AccountExtras } from '../components/AccountExtras.js';
import { PasswordInput } from '../components/PasswordInput.js';

export function SettingsPage() {
  const { t } = useTranslation();
  const { user, refreshUser, logout, clearSession } = useAuth();
  const navigate = useNavigate();
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(user?.name ?? '');
  const [interests, setInterests] = useState((user?.interests ?? []).join(', '));
  const [bio, setBio] = useState(user?.bio ?? '');
  const [portfolioPublic, setPortfolioPublic] = useState(user?.portfolioPublic ?? false);
  const [status, setStatus] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (deleteOpen && !dialog.open) {
      dialog.showModal();
    } else if (!deleteOpen && dialog.open) {
      dialog.close();
    }
  }, [deleteOpen]);

  if (!user) return null;

  const onSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const updated = await apiFetch<UserPublic>('/api/v1/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name,
          bio,
          portfolioPublic,
          interests: interests
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      saveCachedUser(updated);
      await refreshUser();
      setStatus(t('settings.saved'));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const onExport = async () => {
    try {
      const data = await apiFetch<unknown>('/api/v1/auth/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kalvi-vaayil-data.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const onLogoutAll = async () => {
    try {
      await apiFetch('/api/v1/auth/logout-all', { method: 'POST' });
      await logout();
      navigate('/login', { viewTransition: true });
    } catch (err) {
      setStatus(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const closeDeleteModal = () => {
    setDeleteOpen(false);
    setDeletePassword('');
    setDeleteError(null);
  };

  const onConfirmDelete = async (e: FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    setDeleting(true);
    try {
      await apiFetch('/api/v1/auth/me', {
        method: 'DELETE',
        body: JSON.stringify({ currentPassword: deletePassword }),
      });
      closeDeleteModal();
      clearSession();
      navigate('/', { replace: true, viewTransition: true });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AnimatedContent distance={14}>
      <div style={{ maxWidth: 640 }}>
        <h1>{t('settings.title')}</h1>

        {!user.emailVerified && (
          <div
            className="kv-hero-leaf"
            style={{ borderLeftColor: 'var(--kv-mark)', marginBottom: '1rem' }}
          >
            <p style={{ marginBottom: '0.5rem' }}>{t('settings.verifyBanner')}</p>
            <button
              type="button"
              className="kv-btn kv-btn-secondary"
              onClick={() =>
                void apiFetch('/api/v1/auth/verify-email/send', { method: 'POST' })
                  .then(() => setStatus(t('common.success')))
                  .catch((err) => setStatus(err instanceof Error ? err.message : t('common.error')))
              }
            >
              {t('settings.resendVerify')}
            </button>
          </div>
        )}

        {status && (
          <p className="kv-tag" role="status">
            {status}
          </p>
        )}

        <form
          onSubmit={onSave}
          style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.75rem' }}
        >
          <div>
            <label
              htmlFor="s-name"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('auth.name')}
            </label>
            <input
              id="s-name"
              className="kv-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label
              htmlFor="s-interests"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('settings.interests')}
            </label>
            <input
              id="s-interests"
              className="kv-input"
              value={interests}
              onChange={(e) => setInterests(e.target.value)}
            />
          </div>
          <div>
            <label
              htmlFor="s-bio"
              style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
            >
              {t('settings.bio')}
            </label>
            <textarea
              id="s-bio"
              className="kv-input"
              rows={3}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
            />
          </div>
          <div>
            <label
              style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontWeight: 600 }}
            >
              <input
                type="checkbox"
                checked={portfolioPublic}
                onChange={(e) => setPortfolioPublic(e.target.checked)}
              />
              {t('settings.portfolioPublic')}
            </label>
            <p className="kv-muted" style={{ margin: '0.35rem 0 0', fontSize: '0.9rem' }}>
              {t('settings.portfolioHint')}
            </p>
            {portfolioPublic && user.portfolioPublic && (
              <p style={{ margin: '0.35rem 0 0' }}>
                {t('settings.portfolioLink')}:{' '}
                <a href={`/p/${user.username}`}>/p/{user.username}</a>
              </p>
            )}
          </div>
          <button
            type="submit"
            className="kv-btn kv-btn-primary"
            style={{ alignSelf: 'flex-start' }}
          >
            {t('common.save')}
          </button>
        </form>

        <hr className="stylus-rule" />

        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <Link to="/change-password" viewTransition className="kv-btn kv-btn-secondary">
            {t('password.change.link')}
          </Link>
          <button type="button" className="kv-btn kv-btn-secondary" onClick={() => void onExport()}>
            {t('settings.export')}
          </button>
          <button type="button" className="kv-btn kv-btn-mark" onClick={() => void onLogoutAll()}>
            {t('settings.logoutAll')}
          </button>
        </div>

        <hr className="stylus-rule" />

        <AccountExtras />

        <hr className="stylus-rule" />

        <section
          className="kv-hero-leaf"
          style={{ borderLeftColor: 'var(--kv-mark)', marginTop: '0.5rem' }}
        >
          <h2 style={{ marginTop: 0 }}>{t('settings.delete.title')}</h2>
          <p className="kv-muted">{t('settings.delete.hint')}</p>
          <button type="button" className="kv-btn kv-btn-mark" onClick={() => setDeleteOpen(true)}>
            {t('settings.delete.open')}
          </button>
        </section>

        <dialog
          ref={deleteDialogRef}
          onCancel={(e) => {
            e.preventDefault();
            closeDeleteModal();
          }}
          onClick={(e) => {
            if (e.target === deleteDialogRef.current) closeDeleteModal();
          }}
          style={{
            width: 'min(440px, calc(100vw - 24px))',
            padding: 0,
            border: '1px solid var(--kv-line)',
            borderTop: '4px solid var(--kv-mark)',
            borderRadius: 'var(--kv-radius-md)',
            background: 'var(--kv-surface)',
            color: 'var(--kv-ink)',
          }}
        >
          <form
            onSubmit={onConfirmDelete}
            style={{
              padding: '1.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem',
            }}
          >
            <h2 style={{ margin: 0 }}>{t('settings.delete.confirmTitle')}</h2>
            <p className="kv-muted" style={{ margin: 0 }}>
              {t('settings.delete.confirmBody')}
            </p>
            {deleteError && (
              <p className="kv-tag kv-tag-mark" role="alert" style={{ display: 'block' }}>
                {deleteError}
              </p>
            )}
            <div>
              <label
                htmlFor="del-password"
                style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
              >
                {t('settings.delete.passwordLabel')}
              </label>
              <PasswordInput
                id="del-password"
                className="kv-input"
                autoComplete="current-password"
                required
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="kv-btn kv-btn-secondary"
                onClick={closeDeleteModal}
                disabled={deleting}
              >
                {t('settings.delete.cancel')}
              </button>
              <button type="submit" className="kv-btn kv-btn-mark" disabled={deleting}>
                {deleting ? t('common.loading') : t('settings.delete.confirmButton')}
              </button>
            </div>
          </form>
        </dialog>
      </div>
    </AnimatedContent>
  );
}
