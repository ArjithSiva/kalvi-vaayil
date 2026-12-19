import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

export type AuthTab = 'login' | 'register';

interface AuthModalContextValue {
  isOpen: boolean;
  tab: AuthTab;
  setTab: (tab: AuthTab) => void;
  openAuth: (tab?: AuthTab) => void;
  closeAuth: () => void;
}

const AuthModalContext = createContext<AuthModalContextValue | null>(null);

export function AuthModalProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<AuthTab>('login');

  const openAuth = useCallback((nextTab: AuthTab = 'login') => {
    setTab(nextTab);
    setIsOpen(true);
  }, []);

  const closeAuth = useCallback(() => {
    setIsOpen(false);
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem('kv_auth_modal_dismissed', '1');
    }
  }, []);

  return (
    <AuthModalContext.Provider value={{ isOpen, tab, setTab, openAuth, closeAuth }}>
      {children}
    </AuthModalContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuthModal(): AuthModalContextValue {
  const ctx = useContext(AuthModalContext);
  if (!ctx) throw new Error('useAuthModal must be used within AuthModalProvider');
  return ctx;
}
