import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';

interface PortfolioResponse {
  profile: {
    name: string;
    username: string;
    bio: string;
    degree: string;
    interests: string[];
    memberSince: string;
  };
  stats: {
    certificatesCount: number;
    attendedSessionsCount: number;
  };
  certificates: Array<{
    certificateNumber: string;
    verificationId: string;
    signature: string;
    issuedAt: string;
    workshop?: { title: string };
  }>;
}

export function PortfolioPage() {
  const { username } = useParams<{ username: string }>();
  const { t } = useTranslation();

  const query = useQuery({
    queryKey: ['portfolio', username],
    queryFn: () =>
      apiFetch<PortfolioResponse>(`/api/v1/users/p/${encodeURIComponent(username ?? '')}`),
    enabled: Boolean(username),
    retry: false,
  });

  if (query.isLoading) return <Skeleton rows={5} />;
  if (!query.data) return <p className="kv-muted">{t('portfolio.notFound')}</p>;

  const { profile, stats, certificates } = query.data;

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <AnimatedContent distance={12}>
        <section className="kv-hero-leaf">
          <h1>{profile.name}</h1>
          <p className="kv-muted">{`@${profile.username}`}</p>
          {profile.bio && <p>{profile.bio}</p>}
          {profile.degree && <p className="kv-muted">{profile.degree}</p>}
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            <span className="kv-tag">{`${t('portfolio.certificates')}: ${stats.certificatesCount}`}</span>
            <span className="kv-tag">{`${t('portfolio.sessionsAttended')}: ${stats.attendedSessionsCount}`}</span>
          </div>
        </section>
      </AnimatedContent>

      <hr className="stylus-rule" />

      <h2>{t('portfolio.certificates')}</h2>
      {certificates.length > 0 ? (
        <div className="cord-list">
          {certificates.map((c) => (
            <article key={c.certificateNumber} className="cord-item kv-hero-leaf">
              <strong>{c.workshop?.title ?? t('certificate.workshop')}</strong>
              <p className="kv-muted">{c.certificateNumber}</p>
              <Link
                to={`/verify/${c.verificationId}?s=${encodeURIComponent(c.signature)}`}
                viewTransition
                className="kv-btn kv-btn-secondary"
              >
                {t('certificate.verify')}
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <p className="kv-muted">{t('certs.empty')}</p>
      )}
    </div>
  );
}
