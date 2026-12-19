// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locales } from '@kalvi/i18n';
import { ApiError, apiFetch, getAccessToken, getRefreshToken, setTokens } from '../src/lib/api.js';
import { safeHttpUrl } from '../src/lib/format.js';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
}

// Node 25+ defines an uninitialized global `localStorage` getter that can shadow jsdom's
// `window.localStorage` when `--localstorage-file` is not supplied.
if (!window.localStorage || typeof window.localStorage.clear !== 'function') {
  Object.defineProperty(window, 'localStorage', {
    value: createMemoryStorage(),
    configurable: true,
    writable: true,
  });
}

describe('apiFetch session handling', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setTokens('expired-access', 'refresh-1');
  });
  afterEach(() => vi.restoreAllMocks());

  it('refreshes once on 401 and retries the request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { title: 'Unauthorized' }))
      .mockResolvedValueOnce(json(200, { accessToken: 'new-access', refreshToken: 'refresh-2' }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/api/v1/auth/me')).resolves.toEqual({ ok: true });
    expect(getAccessToken()).toBe('new-access');
    expect(getRefreshToken()).toBe('refresh-2');
  });

  it('keeps the session when the refresh endpoint is unreachable', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { title: 'Unauthorized' }))
      .mockRejectedValueOnce(new TypeError('network down'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/api/v1/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(getRefreshToken()).toBe('refresh-1');
  });

  it('keeps the session when the server is waking up (503)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { title: 'Unauthorized' }))
      .mockResolvedValueOnce(json(503, { title: 'Unavailable' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/api/v1/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(getRefreshToken()).toBe('refresh-1');
  });

  it('signs the user out only when the refresh token is rejected', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { title: 'Unauthorized' }))
      .mockResolvedValueOnce(json(401, { code: 'TOKEN_REUSE_DETECTED' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/api/v1/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(getRefreshToken()).toBeNull();
  });

  it('reports network failures as ApiError instead of crashing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(apiFetch('/api/v1/workshops')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });
});

describe('helpers', () => {
  it('only treats http(s) links as safe', () => {
    expect(safeHttpUrl('https://meet.example.com/x')).toBe('https://meet.example.com/x');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });

  it('exposes every locale key as a flat key (no raw keys shown to users)', () => {
    expect(locales.en['announcements.empty']).toBeTruthy();
    expect(locales.ta['gatepass.instructions']).toBeTruthy();
    expect(Object.keys(locales.en).length).toBe(Object.keys(locales.ta).length);
  });
});
