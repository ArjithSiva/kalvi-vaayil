import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AuthResponse, UserPublic } from '@kalvi/contracts';
import {
  ApiError,
  apiFetch,
  clearAuthStorage,
  getAccessToken,
  getRefreshToken,
  readCachedUser,
  saveCachedUser,
  setTokens,
} from './api.js';
import { queryClient } from './queryClient.js';

interface AuthContextValue {
  user: UserPublic | null;
  loading: boolean;
  setSession: (auth: AuthResponse) => void;
  clearSession: () => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Instant open: hydrate immediately from cached user (Plan Section 7.1)
  const [user, setUser] = useState<UserPublic | null>(() => readCachedUser<UserPublic>());
  const [loading, setLoading] = useState<boolean>(
    () => Boolean(getAccessToken()) && !readCachedUser(),
  );

  const refreshUser = useCallback(async () => {
    if (!getAccessToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<UserPublic>('/api/v1/auth/me');
      setUser(me);
      saveCachedUser(me);
    } catch (err) {
      // The API client clears storage only when the server definitively rejected the session.
      // A network error or sleeping server leaves the tokens in place, so keep the cached user.
      if (err instanceof ApiError && err.status === 401 && !getRefreshToken()) {
        clearAuthStorage();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  // Keep tabs in sync: signing out (or in) in one tab updates the others.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'kv_access_token' && event.newValue === null) setUser(null);
      if (event.key === 'kv_user') setUser(readCachedUser<UserPublic>());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setSession = useCallback((auth: AuthResponse) => {
    setTokens(auth.tokens.accessToken, auth.tokens.refreshToken);
    saveCachedUser(auth.user);
    setUser(auth.user);
  }, []);

  const clearSession = useCallback(() => {
    clearAuthStorage();
    queryClient.clear();
    setUser(null);
    void navigator.serviceWorker?.controller?.postMessage('clear-caches');
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getAccessToken()) {
        await apiFetch('/api/v1/auth/logout', { method: 'POST' }, false);
      }
    } catch {
      // Ignore network errors on logout
    } finally {
      clearSession();
    }
  }, [clearSession]);

  return (
    <AuthContext.Provider value={{ user, loading, setSession, clearSession, refreshUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
