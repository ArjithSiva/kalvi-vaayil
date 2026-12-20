import { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Download,
  Languages,
  LogOut,
  MessageSquare,
  Moon,
  Sparkles,
  Sun,
  WifiOff,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/authContext.js';
import { usePwaInstall } from '../lib/pwaInstallContext.js';

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.localStorage.getItem('kv_theme') === 'dark' ? 'dark' : 'light';
}

export function Layout() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { canInstall, isInstalled, installing, promptInstall } = usePwaInstall();
  const navigate = useNavigate();
  const [offline, setOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const initial = getInitialTheme();
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', initial);
    }
    return initial;
  });

  useEffect(() => {
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    window.localStorage.setItem('kv_theme', next);
  };

  const toggleLang = () => {
    void i18n.changeLanguage(i18n.language === 'ta' ? 'en' : 'ta');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/', { viewTransition: true });
  };

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `kv-nav-link ${isActive ? 'is-active' : ''}`;
  const bnavClass = ({ isActive }: { isActive: boolean }) =>
    `kv-bnav-link ${isActive ? 'is-active' : ''}`;

  const controls = (
    <>
      <button
        type="button"
        className="kv-btn kv-btn-secondary kv-topbar-btn"
        onClick={toggleLang}
        aria-label={t('nav.switchLang')}
      >
        <Languages size={17} strokeWidth={1.75} aria-hidden="true" />
        <span>{i18n.language === 'ta' ? 'EN' : 'தமிழ்'}</span>
      </button>
      <button
        type="button"
        className="kv-btn kv-btn-secondary kv-topbar-btn"
        onClick={toggleTheme}
        aria-label={theme === 'light' ? t('nav.themeDark') : t('nav.themeLight')}
      >
        {theme === 'light' ? (
          <Moon size={17} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Sun size={17} strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
    </>
  );

  return (
    <div className="kv-shell">
      {user ? (
        <header className="kv-topbar">
          <NavLink
            to={user.mustChangePassword ? '/change-password' : '/'}
            viewTransition
            className="kv-brand"
          >
            <BookOpen size={20} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('app.name')}</span>
          </NavLink>

          {!user.mustChangePassword && (
            <nav className="kv-nav" aria-label={t('nav.navigation')}>
              <NavLink to="/" end viewTransition className={navClass}>
                {t('nav.dashboard')}
              </NavLink>
              <NavLink to="/discover" viewTransition className={navClass}>
                {t('nav.discover')}
              </NavLink>
              <NavLink to="/tutor" viewTransition className={navClass}>
                {t('nav.tutor')}
              </NavLink>
              <NavLink to="/community" viewTransition className={navClass}>
                {t('nav.community')}
              </NavLink>
              <NavLink to="/certificates" viewTransition className={navClass}>
                {t('nav.certificates')}
              </NavLink>
              {(user.role === 'organizer' || user.role === 'admin') && (
                <NavLink to="/organizer" viewTransition className={navClass}>
                  {t('nav.organizer')}
                </NavLink>
              )}
              {user.role === 'admin' && (
                <NavLink to="/admin" viewTransition className={navClass}>
                  {t('nav.admin')}
                </NavLink>
              )}
              <NavLink to="/settings" viewTransition className={navClass}>
                {t('nav.settings')}
              </NavLink>
            </nav>
          )}

          <div className="kv-topbar-controls">
            {controls}
            <button
              type="button"
              className="kv-btn kv-btn-secondary kv-topbar-btn"
              onClick={() => void handleLogout()}
              aria-label={t('nav.logout')}
            >
              <LogOut size={17} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </header>
      ) : (
        /* No top bar before login: only compact floating EN/தமிழ் + Dark mode toggles in top-right */
        <div className="kv-floating-controls">
          {canInstall && !isInstalled && (
            <button
              type="button"
              className="kv-btn kv-btn-secondary kv-topbar-btn kv-mobile-only"
              disabled={installing}
              onClick={() => void promptInstall()}
              aria-label={t('pwa.install')}
            >
              <Download size={17} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          {controls}
        </div>
      )}

      {offline && (
        <div
          role="status"
          style={{
            background: 'var(--kv-mark-soft)',
            color: 'var(--kv-mark)',
            padding: '0.5rem 1.25rem',
            paddingRight: user ? '1.25rem' : '9.5rem',
            minHeight: user ? undefined : 54,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontSize: '0.9rem',
            fontWeight: 600,
          }}
        >
          <WifiOff size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{t('offline.banner')}</span>
        </div>
      )}

      <main
        className="kv-main kv-page-enter"
        style={user ? undefined : { paddingTop: '4.5rem', paddingBottom: '2.5rem' }}
      >
        <Outlet />
      </main>

      {user && !user.mustChangePassword && (
        <nav className="kv-bottom-nav" aria-label={t('nav.navigation')}>
          <NavLink to="/" end viewTransition className={bnavClass}>
            <Calendar size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.dashboard')}</span>
          </NavLink>
          <NavLink to="/discover" viewTransition className={bnavClass}>
            <BookOpen size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.discover')}</span>
          </NavLink>
          <NavLink to="/tutor" viewTransition className={bnavClass}>
            <Sparkles size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.tutor')}</span>
          </NavLink>
          <NavLink to="/community" viewTransition className={bnavClass}>
            <MessageSquare size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.community')}</span>
          </NavLink>
          {canInstall && !isInstalled && (
            <button
              type="button"
              className="kv-bnav-link"
              disabled={installing}
              onClick={() => void promptInstall()}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--kv-accent)',
                fontWeight: 600,
              }}
            >
              <Download size={19} strokeWidth={1.75} aria-hidden="true" />
              <span>{t('pwa.installShort')}</span>
            </button>
          )}
        </nav>
      )}
    </div>
  );
}
