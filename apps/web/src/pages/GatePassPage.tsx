import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { QrImage } from '../components/QrImage.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';

interface GatePassResponse {
  gatePassId: string;
  token: string;
  workshopTitle: string;
  venue: string;
  isValid: boolean;
  scannedAt: string | null;
}

export function GatePassPage() {
  const { workshopId } = useParams<{ workshopId: string }>();
  const { t } = useTranslation();

  const query = useQuery({
    queryKey: ['gatepass', workshopId],
    queryFn: () => apiFetch<GatePassResponse>(`/api/v1/gatepass/workshops/${workshopId}`),
    enabled: Boolean(workshopId),
    retry: false,
  });

  if (query.isLoading) return <Skeleton rows={4} />;
  if (query.isError || !query.data) {
    return (
      <AnimatedContent distance={12}>
        <p className="kv-muted">
          {query.error instanceof Error ? query.error.message : t('common.error')}
        </p>
        <Link
          to={`/workshops/${workshopId ?? ''}`}
          viewTransition
          className="kv-btn kv-btn-secondary"
        >
          {t('workshop.viewDetails')}
        </Link>
      </AnimatedContent>
    );
  }

  const pass = query.data;
  return (
    <AnimatedContent distance={16}>
      <section
        style={{
          maxWidth: 520,
          margin: '1.5rem auto',
          background: 'var(--kv-surface)',
          border: '2px solid var(--kv-leaf)',
          outline: '1px solid var(--kv-accent)',
          outlineOffset: -8,
          padding: 'clamp(1.25rem, 4vw, 2rem)',
        }}
      >
        <span className={pass.isValid ? 'kv-tag' : 'kv-tag kv-tag-mark'}>
          {pass.isValid ? t('gatepass.valid') : t('gatepass.used')}
        </span>
        <h1 style={{ marginTop: '0.75rem' }}>{pass.workshopTitle}</h1>
        {pass.venue && <p className="kv-muted">{pass.venue}</p>}
        <div style={{ marginTop: '1rem', textAlign: 'center' }}>
          <QrImage value={pass.token} size={240} label={t('gatepass.tokenLabel')} />
          <p className="kv-muted" style={{ fontSize: '0.85rem' }}>
            {t('gatepass.instructions')}
          </p>
        </div>
        <div
          style={{
            marginTop: '1rem',
            padding: '0.9rem',
            background: 'var(--kv-surface-alt)',
            border: '1px solid var(--kv-line)',
          }}
        >
          <div className="kv-muted" style={{ fontSize: '0.82rem', marginBottom: '0.35rem' }}>
            {t('gatepass.tokenLabel')}
          </div>
          <code style={{ wordBreak: 'break-all', fontSize: '0.88rem' }}>{pass.token}</code>
        </div>
      </section>
    </AnimatedContent>
  );
}
