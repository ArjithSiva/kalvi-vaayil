import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { ContinueLearning } from '../components/ContinueLearning.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';

interface RegResponse {
  registrations: Array<{
    _id: string;
    mode: string;
    workshopId: { _id: string; title: string; mode: string; venue?: string; startDate?: string };
  }>;
  waitlist: Array<{ _id: string; position: number; workshopId: { _id: string; title: string } }>;
}

interface RecResponse {
  items: Array<{ workshopId: string; title: string; score: number; reasons: string[] }>;
}

export function DashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();

  const regsQuery = useQuery({
    queryKey: ['registrations', 'me'],
    queryFn: () => apiFetch<RegResponse>('/api/v1/registrations/me'),
    enabled: Boolean(user),
  });

  const recsQuery = useQuery({
    queryKey: ['recommendations'],
    queryFn: () => apiFetch<RecResponse>('/api/v1/recommendations'),
    enabled: Boolean(user),
  });

  const firstReg = regsQuery.data?.registrations[0];

  return (
    <div className="kv-split">
      <div>
        <AnimatedContent distance={12} durationMs={280}>
          <section className="kv-hero-leaf">
            <span className="kv-tag">{t('app.tagline')}</span>
            <h1 style={{ marginTop: '0.65rem' }}>
              {firstReg ? firstReg.workshopId.title : t('app.name')}
            </h1>
            <p className="kv-muted">{user ? `${user.name}` : t('auth.loginSubtitle')}</p>
            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginTop: '1rem' }}>
              {firstReg ? (
                <Link
                  to={`/workshops/${firstReg.workshopId._id}`}
                  viewTransition
                  className="kv-btn kv-btn-primary"
                >
                  {t('workshop.viewDetails')}
                </Link>
              ) : (
                <Link to="/discover" viewTransition className="kv-btn kv-btn-primary">
                  {t('nav.discover')}
                </Link>
              )}
              <Link
                to={user ? '/tutor' : '/login'}
                viewTransition
                className="kv-btn kv-btn-secondary"
              >
                {user ? t('nav.tutor') : t('auth.login')}
              </Link>
            </div>
          </section>
        </AnimatedContent>

        <hr className="stylus-rule" />

        <ContinueLearning />

        <AnimatedContent distance={14} delayMs={60} durationMs={300}>
          <h2>{t('workshop.sessions')}</h2>
          {regsQuery.isLoading ? (
            <Skeleton rows={3} />
          ) : regsQuery.data && regsQuery.data.registrations.length > 0 ? (
            <div className="cord-list">
              {regsQuery.data.registrations.map((reg, idx) => (
                <div key={reg._id} className={`cord-item ${idx === 0 ? 'is-live' : ''}`}>
                  <Link
                    to={`/workshops/${reg.workshopId._id}`}
                    viewTransition
                    style={{ fontWeight: 600 }}
                  >
                    {reg.workshopId.title}
                  </Link>
                  <p className="kv-muted" style={{ margin: 0 }}>
                    {t(`workshop.mode.${reg.mode === 'both' ? 'hybrid' : reg.mode}`)}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="kv-muted">{t('workshop.noSessions')}</p>
          )}
        </AnimatedContent>
      </div>

      <AnimatedContent distance={16} delayMs={110} durationMs={320}>
        <aside>
          <h2>{t('recs.title')}</h2>
          {recsQuery.isLoading ? (
            <Skeleton rows={3} />
          ) : recsQuery.data && recsQuery.data.items.length > 0 ? (
            <table className="kv-ledger">
              <thead>
                <tr>
                  <th>{t('workshop.title')}</th>
                </tr>
              </thead>
              <tbody>
                {recsQuery.data.items.slice(0, 5).map((rec) => (
                  <tr key={rec.workshopId}>
                    <td>
                      <Link
                        to={`/workshops/${rec.workshopId}`}
                        viewTransition
                        style={{ fontWeight: 600 }}
                      >
                        {rec.title}
                      </Link>
                      {rec.reasons[0] && (
                        <div className="kv-muted" style={{ fontSize: '0.85rem' }}>
                          {rec.reasons[0]}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="kv-muted">{t('recs.empty')}</p>
          )}
        </aside>
      </AnimatedContent>
    </div>
  );
}
