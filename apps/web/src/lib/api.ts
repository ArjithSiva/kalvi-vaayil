const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

const ACCESS_KEY = 'kv_access_token';
const REFRESH_KEY = 'kv_refresh_token';
const USER_KEY = 'kv_user';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function getAccessToken(): string | null {
  return typeof window !== 'undefined' ? window.localStorage.getItem(ACCESS_KEY) : null;
}

export function getRefreshToken(): string | null {
  return typeof window !== 'undefined' ? window.localStorage.getItem(REFRESH_KEY) : null;
}

export function setTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ACCESS_KEY, accessToken);
  window.localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearAuthStorage(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
  window.localStorage.removeItem(USER_KEY);
}

export function saveCachedUser<T>(user: T): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function readCachedUser<T>(): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

let refreshPromise: Promise<boolean> | null = null;

/** Tokens in storage that the server has definitively rejected (as opposed to a flaky network). */
const AUTH_REJECTED = new Set([400, 401, 403]);

async function refreshOnce(refreshToken: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (res.ok) {
      const data = (await res.json()) as { accessToken: string; refreshToken: string };
      setTokens(data.accessToken, data.refreshToken);
      return true;
    }
    // Another tab may have rotated the token a moment ago: if storage holds a newer one, that counts as success.
    if (getRefreshToken() !== refreshToken) return true;
    // Only a definitive rejection ends the session; 5xx/429 (e.g. a sleeping Render instance) must not.
    if (AUTH_REJECTED.has(res.status)) clearAuthStorage();
    return false;
  } catch {
    // Offline or server unreachable: keep the session so the user can retry later.
    return getRefreshToken() !== refreshToken;
  }
}

async function tryRefreshTokens(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        // Serialise refreshes across tabs: two tabs rotating the same token would look like token theft.
        const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
        if (locks) {
          return await locks.request('kv-token-refresh', async () => {
            const current = getRefreshToken();
            if (!current) return false;
            // A tab that held the lock before us already refreshed.
            if (current !== refreshToken) return true;
            return refreshOnce(current);
          });
        }
        return await refreshOnce(refreshToken);
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function authorizedFetch(
  path: string,
  init: RequestInit | undefined,
  allowRetry: boolean,
): Promise<Response> {
  const token = getAccessToken();
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type') && init?.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Cannot reach the server. Check your connection and try again.',
    );
  }

  if (
    res.status === 401 &&
    allowRetry &&
    token &&
    !path.includes('/auth/refresh') &&
    !path.includes('/auth/login')
  ) {
    const refreshed = await tryRefreshTokens();
    if (refreshed) return authorizedFetch(path, init, false);
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      code?: string;
      detail?: string;
      title?: string;
    };
    throw new ApiError(
      res.status,
      body.code ?? 'API_ERROR',
      body.detail ?? body.title ?? res.statusText,
    );
  }
  return res;
}

export async function apiFetch<T>(path: string, init?: RequestInit, allowRetry = true): Promise<T> {
  const res = await authorizedFetch(path, init, allowRetry);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Authenticated binary download (e.g. certificate PDF), saved through a temporary object URL. */
export async function apiDownload(path: string, fallbackName: string): Promise<void> {
  const res = await authorizedFetch(path, undefined, true);
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
