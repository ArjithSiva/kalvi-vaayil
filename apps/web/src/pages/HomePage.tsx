import { useEffect } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  Download,
  MessageSquare,
  QrCode,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { useAuth } from '../lib/authContext.js';
import { useAuthModal } from '../lib/authModalContext.js';
import { usePwaInstall } from '../lib/pwaInstallContext.js';

export function HomePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { openAuth } = useAuthModal();
  const { canInstall, isInstalled, installing, promptInstall } = usePwaInstall();

  // Open the Login/Register popup on first unauthenticated visit (dismissible with X to view hero)
  useEffect(() => {
    if (user) return;
    if (
      typeof window !== 'undefined' &&
      !window.sessionStorage.getItem('kv_auth_modal_dismissed')
    ) {
      openAuth('login');
    }
  }, [openAuth, user]);

  const features = [
    { icon: Calendar, title: t('home.f1Title'), desc: t('home.f1Desc'), live: true },
    { icon: QrCode, title: t('home.f2Title'), desc: t('home.f2Desc'), live: false },
    { icon: Sparkles, title: t('home.f3Title'), desc: t('home.f3Desc'), live: false },
    { icon: Award, title: t('home.f4Title'), desc: t('home.f4Desc'), live: false },
    { icon: MessageSquare, title: t('home.f5Title'), desc: t('home.f5Desc'), live: false },
    { icon: Smartphone, title: t('home.f6Title'), desc: t('home.f6Desc'), live: false },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Hero — Kalvi Vaayil name & title (no "Workshop & Learning Portal" label) */}
      <AnimatedContent distance={14} durationMs={320}>
        <section
          className="kv-hero-leaf"
          style={{
            padding: 'clamp(1.5rem, 4vw, 2.5rem)',
            borderLeftWidth: 6,
          }}
        >
          <h1
            style={{
              fontSize: 'clamp(2rem, 4.2vw, 3rem)',
              color: 'var(--kv-accent)',
              marginBottom: '0.35rem',
            }}
          >
            {t('app.name')}
          </h1>
          <h2
            style={{
              fontSize: 'clamp(1.2rem, 2.4vw, 1.6rem)',
              maxWidth: '34ch',
              marginBottom: '0.75rem',
            }}
          >
            {t('home.heroTitle')}
          </h2>
          <p className="kv-muted" style={{ maxWidth: '64ch', fontSize: '1.02rem' }}>
            {t('home.heroLead')}
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1.25rem' }}>
            <Link to="/discover" viewTransition className="kv-btn kv-btn-primary">
              <BookOpen size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{t('home.ctaDiscover')}</span>
            </Link>
            <Link to="/register" viewTransition className="kv-btn kv-btn-secondary">
              {t('home.ctaJoin')}
            </Link>
            <Link to="/login" viewTransition className="kv-btn kv-btn-secondary">
              {t('auth.login')}
            </Link>
            {canInstall && !isInstalled && (
              <button
                type="button"
                className="kv-btn kv-btn-secondary"
                disabled={installing}
                onClick={() => void promptInstall()}
              >
                <Download size={18} strokeWidth={1.75} aria-hidden="true" />
                <span>{installing ? t('pwa.installing') : t('pwa.install')}</span>
              </button>
            )}
          </div>
        </section>
      </AnimatedContent>

      {/* Features (Olai cord thread) */}
      <section>
        <AnimatedContent distance={12} durationMs={280}>
          <h2>{t('home.offersHeading')}</h2>
          <hr className="stylus-rule" />
        </AnimatedContent>

        <div className="cord-list" style={{ marginTop: '1rem' }}>
          {features.map((f, idx) => {
            const Icon = f.icon;
            return (
              <AnimatedContent
                key={f.title}
                distance={14}
                delayMs={Math.min(idx * 45, 225)}
                durationMs={300}
              >
                <div className={`cord-item ${f.live ? 'is-live' : ''}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Icon
                      size={18}
                      strokeWidth={1.75}
                      color="var(--kv-accent)"
                      aria-hidden="true"
                    />
                    <strong style={{ fontSize: '1.02rem' }}>{f.title}</strong>
                  </div>
                  <p className="kv-muted" style={{ margin: '0.25rem 0 0', maxWidth: '66ch' }}>
                    {f.desc}
                  </p>
                </div>
              </AnimatedContent>
            );
          })}
        </div>
      </section>

      {/* Live Rendered Olai Certificate Scroll Preview */}
      <section>
        <AnimatedContent distance={12} durationMs={280}>
          <h2>{t('home.certSectionTitle')}</h2>
          <p className="kv-muted" style={{ maxWidth: '64ch' }}>
            {t('home.certSectionLead')}
          </p>
        </AnimatedContent>

        <AnimatedContent distance={18} delayMs={80} durationMs={360}>
          <figure
            style={{
              margin: '1rem auto 0',
              maxWidth: 760,
              background: 'var(--kv-surface)',
              border: '3px solid var(--kv-leaf)',
              outline: '1px solid var(--kv-accent)',
              outlineOffset: -10,
              padding: 'clamp(1.5rem, 4vw, 2.5rem)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <span className="kv-tag">{t('home.certSampleBadge')}</span>
              <span
                style={{
                  fontFamily: 'var(--kv-font-heading)',
                  fontWeight: 700,
                  color: 'var(--kv-accent)',
                }}
              >
                {t('app.name')}
              </span>
            </div>

            <h3
              style={{
                marginTop: '1rem',
                fontSize: 'clamp(1.3rem, 2.6vw, 1.85rem)',
                color: 'var(--kv-ink)',
              }}
            >
              {t('certificate.title')}
            </h3>

            <hr className="stylus-rule" />

            <p
              style={{
                fontFamily: 'var(--kv-font-heading)',
                fontSize: 'clamp(1.25rem, 2.5vw, 1.65rem)',
                fontWeight: 700,
                color: 'var(--kv-accent)',
                margin: '0.5rem 0',
              }}
            >
              {t('home.certSampleName')}
            </p>
            <p style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              {t('home.certSampleWorkshop')}
            </p>
            <p className="kv-muted">{t('home.certSampleMeta')}</p>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: '1rem',
                flexWrap: 'wrap',
                marginTop: '1.5rem',
                paddingTop: '1rem',
                borderTop: '1px solid var(--kv-line)',
              }}
            >
              <div style={{ fontSize: '0.9rem' }} className="kv-muted">
                <div>{t('home.certSampleId')}</div>
                <div>{t('home.certSampleDate')}</div>
              </div>

              <div style={{ textAlign: 'center' }}>
                <div
                  style={{
                    background: '#ffffff',
                    padding: 6,
                    border: '1px solid var(--kv-line)',
                    display: 'inline-block',
                  }}
                >
                  <svg
                    width="64"
                    height="64"
                    viewBox="0 0 36 36"
                    fill="none"
                    stroke="#1B1A17"
                    strokeWidth="2"
                    aria-label={t('home.certSampleScan')}
                  >
                    <rect x="2" y="2" width="12" height="12" />
                    <rect x="22" y="2" width="12" height="12" />
                    <rect x="2" y="22" width="12" height="12" />
                    <path d="M18 6v12m-6 0h12m-2 6h4v4h-4zm8-4h4v12h-4zm-12 8h8v4h-8z" />
                  </svg>
                </div>
                <div className="kv-muted" style={{ fontSize: '0.78rem' }}>
                  {t('home.certSampleScan')}
                </div>
              </div>
            </div>
          </figure>
        </AnimatedContent>
      </section>

      {/* Bottom CTA */}
      <AnimatedContent distance={12} durationMs={280}>
        <section
          style={{
            borderTop: '1px solid var(--kv-line)',
            paddingTop: '1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ maxWidth: '58ch' }}>
            <h2 style={{ marginBottom: '0.25rem' }}>{t('home.bottomHeading')}</h2>
            <p className="kv-muted" style={{ margin: 0 }}>
              {t('home.bottomLead')}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
            <Link to="/discover" viewTransition className="kv-btn kv-btn-primary">
              {t('home.ctaDiscover')}
            </Link>
            <Link to="/login" viewTransition className="kv-btn kv-btn-secondary">
              {t('auth.signInOrRegister')}
            </Link>
          </div>
        </section>
      </AnimatedContent>
    </div>
  );
}
