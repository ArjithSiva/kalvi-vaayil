import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiDownload, apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';

interface CertItem {
  _id: string;
  certificateNumber: string;
  verificationId: string;
  signature: string;
  status: 'issued' | 'revoked';
  attendancePercent: number;
  issuedAt: string;
  workshopId?: { title: string };
}

export function CertificatesPage() {
  const { t } = useTranslation();
  const { user } = useAuth();

  const query = useQuery({
    queryKey: ['certificates', 'me'],
    queryFn: () => apiFetch<{ items: CertItem[] }>('/api/v1/certificates/me'),
    enabled: Boolean(user),
  });

  if (!user) {
    return (
      <AnimatedContent distance={12}>
        <h1>{t('certs.title')}</h1>
        <Link to="/login" viewTransition className="kv-btn kv-btn-primary">
          {t('auth.login')}
        </Link>
      </AnimatedContent>
    );
  }

  return (
    <div>
      <AnimatedContent distance={12}>
        <h1>{t('certs.title')}</h1>
      </AnimatedContent>
      <hr className="stylus-rule" />
      {query.isLoading ? (
        <Skeleton rows={4} />
      ) : query.data && query.data.items.length > 0 ? (
        <div className="cord-list">
          {query.data.items.map((cert, i) => (
            <AnimatedContent key={cert._id} distance={14} delayMs={Math.min(i * 45, 225)}>
              <article
                className="cord-item"
                style={{
                  background: 'var(--kv-surface)',
                  border: '2px solid var(--kv-leaf)',
                  padding: '1.25rem',
                }}
              >
                <span className={cert.status === 'revoked' ? 'kv-tag kv-tag-mark' : 'kv-tag'}>
                  {cert.status === 'revoked' ? t('certs.revoked') : t('certificate.approved')}
                </span>
                <h2 style={{ marginTop: '0.5rem' }}>
                  {cert.workshopId?.title ?? t('certificate.workshop')}
                </h2>
                <p className="kv-muted">{cert.certificateNumber}</p>
                <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="kv-btn kv-btn-primary"
                    onClick={() =>
                      void apiDownload(
                        `/api/v1/certificates/${cert._id}/pdf`,
                        `${cert.certificateNumber}.pdf`,
                      ).catch(() => undefined)
                    }
                  >
                    {t('certs.download')}
                  </button>
                  <Link
                    to={`/verify/${cert.verificationId}?s=${encodeURIComponent(cert.signature)}`}
                    viewTransition
                    className="kv-btn kv-btn-secondary"
                  >
                    {t('certificate.verify')}
                  </Link>
                </div>
              </article>
            </AnimatedContent>
          ))}
        </div>
      ) : (
        <p className="kv-muted">{t('certs.empty')}</p>
      )}
    </div>
  );
}
