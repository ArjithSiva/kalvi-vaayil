import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  getReduceMotion,
  getTextSize,
  saveAccessibility,
  TEXT_SIZES,
  type TextSize,
} from '../lib/accessibility.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { PasswordInput } from './PasswordInput.js';
import { replayTour } from '../lib/quickTour.js';
import { UpdateAppButton } from './UpdateAppButton.js';

interface Device {
  id: string;
  deviceLabel: string;
  lastUsedAt: string;
  isCurrent: boolean;
}

interface Ticket {
  uploadUrl: string;
  method: string;
  fields: Record<string, string>;
  publicId: string;
}

/** Accessibility, app, photo, email and signed-in devices. */
export function AccountExtras() {
  const { t, i18n } = useTranslation();
  const { user, refreshUser } = useAuth();
  const qc = useQueryClient();
  const [size, setSize] = useState<TextSize>(getTextSize);
  const [calm, setCalm] = useState(getReduceMotion);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState<string | null>(null);

  const fail = (err: unknown) => setNote(err instanceof Error ? err.message : t('common.error'));

  const devices = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => apiFetch<Device[]>('/api/v1/auth/sessions'),
  });
  const signOut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/auth/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['auth', 'sessions'] }),
    onError: fail,
  });

  const photo = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > 2 * 1024 * 1024) throw new Error(t('account.photoTooBig'));
      const ticket = await apiFetch<Ticket>('/api/v1/auth/avatar/upload-ticket', {
        method: 'POST',
      });
      const form = new FormData();
      Object.entries(ticket.fields).forEach(([k, v]) => form.append(k, v));
      form.append('file', file);
      const res = await fetch(ticket.uploadUrl, { method: ticket.method, body: form });
      if (!res.ok) throw new Error(t('resource.upload.failed'));
      await apiFetch('/api/v1/auth/avatar', {
        method: 'PUT',
        body: JSON.stringify({ publicId: ticket.publicId }),
      });
      await refreshUser();
    },
    onSuccess: () => setNote(t('common.success')),
    onError: fail,
  });

  const changeEmail = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/auth/email/change', {
        method: 'POST',
        body: JSON.stringify({ newEmail: email, currentPassword: password }),
      });
      setEmail('');
      setPassword('');
      setNote(t('account.emailSent'));
    } catch (err) {
      fail(err);
    }
  };

  const update = (nextSize: TextSize, nextCalm: boolean) => {
    setSize(nextSize);
    setCalm(nextCalm);
    saveAccessibility(nextSize, nextCalm);
  };

  const onPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) photo.mutate(file);
    e.target.value = '';
  };

  return (
    <div className="kv-stack">
      {note && (
        <p className="kv-tag" role="status">
          {note}
        </p>
      )}

      <section className="kv-card kv-stack">
        <h2>{t('a11y.title')}</h2>
        <div>
          <strong>{t('a11y.textSize')}</strong>
          <div className="kv-row">
            {TEXT_SIZES.map((option) => (
              <button
                key={option}
                type="button"
                className={`kv-btn ${size === option ? 'kv-btn-primary' : 'kv-btn-secondary'}`}
                aria-pressed={size === option}
                onClick={() => update(option, calm)}
              >
                {t(`a11y.size.${option}`)}
              </button>
            ))}
          </div>
        </div>
        <label className="kv-row">
          <input type="checkbox" checked={calm} onChange={(e) => update(size, e.target.checked)} />
          {t('a11y.reduceMotion')}
        </label>
      </section>

      <section className="kv-card kv-stack">
        <h2>{t('account.app')}</h2>
        <div className="kv-row">
          <UpdateAppButton />
          <button type="button" className="kv-btn kv-btn-secondary" onClick={replayTour}>
            {t('tour.replay')}
          </button>
        </div>
      </section>

      <section className="kv-card kv-stack">
        <h2>{t('account.photo')}</h2>
        <div className="kv-row">
          {user?.avatarUrl && (
            <img
              src={user.avatarUrl}
              alt=""
              width={56}
              height={56}
              style={{ borderRadius: '50%', objectFit: 'cover' }}
            />
          )}
          <input type="file" accept="image/*" disabled={photo.isPending} onChange={onPhoto} />
        </div>
      </section>

      <section className="kv-card">
        <form className="kv-stack" onSubmit={(e) => void changeEmail(e)}>
          <h2>{t('account.changeEmail')}</h2>
          <input
            className="kv-input"
            type="email"
            required
            aria-label={t('account.newEmail')}
            placeholder={t('account.newEmail')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <PasswordInput
            required
            aria-label={t('settings.delete.passwordLabel')}
            placeholder={t('settings.delete.passwordLabel')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="submit" className="kv-btn kv-btn-secondary">
            {t('account.changeEmail')}
          </button>
        </form>
      </section>

      <section className="kv-card kv-stack">
        <h2>{t('account.devices')}</h2>
        {devices.data?.map((d) => (
          <div key={d.id} className="kv-row" style={{ justifyContent: 'space-between' }}>
            <span>
              {d.deviceLabel || t('account.unknownDevice')}
              <span className="kv-muted">
                {' · '}
                {new Date(d.lastUsedAt).toLocaleDateString(i18n.language)}
              </span>
            </span>
            {d.isCurrent ? (
              <span className="kv-tag">{t('account.thisDevice')}</span>
            ) : (
              <button
                type="button"
                className="kv-btn kv-btn-secondary"
                onClick={() => signOut.mutate(d.id)}
              >
                {t('account.signOut')}
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
