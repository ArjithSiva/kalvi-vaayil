import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  ClipboardList,
  Download,
  Languages,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Route as RouteIcon,
  Settings,
  Shield,
  Sparkles,
  Sun,
  WifiOff,
} from 'lucide-react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/authContext.js';
import { usePwaInstall } from '../lib/pwaInstallContext.js';

const UpdateAppButton = lazy(() =>
  import('./UpdateAppButton.js').then((m) => ({ default: m.UpdateAppButton })),
);

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.localStorage.getItem('kv_theme') === 'dark' ? 'dark' : 'light';
}

export function Layout() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { canInstall, isInstalled, installing, promptInstall } = usePwaInstall();
  const navigate = useNavigate();
  const location = useLocation();
  const sheetRef = useRef<HTMLDialogElement>(null);
  const sheetCloseTimer = useRef<number | null>(null);
  const [sheetState, setSheetState] = useState<'closed' | 'open' | 'closing'>('closed');

  const closeSheet = () => {
    const dialog = sheetRef.current;
    if (!dialog || !dialog.open) return;
    const reduced =
      document.documentElement.getAttribute('data-motion') === 'reduce' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    if (reduced) {
      dialog.close();
      setSheetState('closed');
      return;
    }
    setSheetState('closing');
    if (sheetCloseTimer.current !== null) window.clearTimeout(sheetCloseTimer.current);
    sheetCloseTimer.current = window.setTimeout(() => {
      dialog.close();
      setSheetState('closed');
      sheetCloseTimer.current = null;
    }, 150);
  };

  const openSheet = () => {
    const dialog = sheetRef.current;
    if (!dialog) return;
    if (sheetCloseTimer.current !== null) {
      window.clearTimeout(sheetCloseTimer.current);
      sheetCloseTimer.current = null;
    }
    if (!dialog.open) dialog.showModal();
    window.requestAnimationFrame(() => setSheetState('open'));
  };

  useEffect(() => {
    return () => {
      if (sheetCloseTimer.current !== null) window.clearTimeout(sheetCloseTimer.current);
    };
  }, []);

  useEffect(() => {
    closeSheet();
  }, [location.pathname]);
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
    // Leave the protected page first, so signing in again starts at Home, not on that page.
    navigate('/', { replace: true });
    await logout();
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
              <NavLink to="/" end viewTransition className={navClass} data-tour="home">
                {t('nav.dashboard')}
              </NavLink>
              <NavLink to="/discover" viewTransition className={navClass} data-tour="discover">
                {t('nav.discover')}
              </NavLink>
              <NavLink to="/tutor" viewTransition className={navClass} data-tour="tutor">
                {t('nav.tutor')}
              </NavLink>
              <NavLink to="/community" viewTransition className={navClass} data-tour="community">
                {t('nav.community')}
              </NavLink>
              <NavLink to="/paths" viewTransition className={navClass}>
                {t('nav.paths')}
              </NavLink>
              <NavLink to="/certificates" viewTransition className={navClass} data-tour="more">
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
            {!user.mustChangePassword && (
              <NavLink
                to="/notifications"
                className="kv-btn kv-btn-secondary kv-topbar-btn"
                aria-label={t('nav.notifications')}
              >
                <Bell size={17} strokeWidth={1.75} aria-hidden="true" />
              </NavLink>
            )}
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
          <NavLink to="/" end viewTransition className={bnavClass} data-tour="home">
            <Calendar size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.dashboard')}</span>
          </NavLink>
          <NavLink to="/discover" viewTransition className={bnavClass} data-tour="discover">
            <BookOpen size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.discover')}</span>
          </NavLink>
          <NavLink to="/tutor" viewTransition className={bnavClass} data-tour="tutor">
            <Sparkles size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.tutor')}</span>
          </NavLink>
          <NavLink to="/community" viewTransition className={bnavClass} data-tour="community">
            <MessageSquare size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.community')}</span>
          </NavLink>
          <button type="button" className="kv-bnav-link" data-tour="more" onClick={openSheet}>
            <Menu size={19} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('nav.more')}</span>
          </button>
        </nav>
      )}

      {user && !user.mustChangePassword && (
        <dialog
          ref={sheetRef}
          className="kv-sheet"
          data-state={sheetState}
          aria-label={t('nav.more')}
          onCancel={(e) => {
            e.preventDefault();
            closeSheet();
          }}
          onClick={(e) => {
            if (e.target === sheetRef.current) closeSheet();
          }}
        >
          <div className="kv-sheet-grid">
            {[
              { to: '/paths', icon: RouteIcon, label: t('nav.paths'), show: true },
              { to: '/certificates', icon: Award, label: t('nav.certificates'), show: true },
              { to: '/notifications', icon: Bell, label: t('nav.notifications'), show: true },
              { to: '/settings', icon: Settings, label: t('nav.settings'), show: true },
              {
                to: '/organizer',
                icon: ClipboardList,
                label: t('nav.organizer'),
                show: user.role === 'organizer' || user.role === 'admin',
              },
              { to: '/admin', icon: Shield, label: t('nav.admin'), show: user.role === 'admin' },
            ]
              .filter((item) => item.show)
              .map(({ to, icon: Icon, label }) => (
                <NavLink key={to} to={to} className="kv-btn kv-btn-secondary">
                  <Icon size={18} aria-hidden="true" />
                  <span>{label}</span>
                </NavLink>
              ))}
            <Suspense fallback={null}>
              <UpdateAppButton />
            </Suspense>
            {canInstall && !isInstalled && (
              <button
                type="button"
                className="kv-btn kv-btn-primary"
                disabled={installing}
                onClick={() => void promptInstall()}
              >
                <Download size={18} aria-hidden="true" />
                <span>{t('pwa.installShort')}</span>
              </button>
            )}
          </div>
        </dialog>
      )}
    </div>
  );
}
