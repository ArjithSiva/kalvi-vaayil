// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isIosSafari, isStandaloneMode } from '../src/lib/pwaInstallContext.js';

describe('PWA install detection helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detects standalone display mode', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });
    expect(isStandaloneMode()).toBe(true);
  });

  it('returns false for non-standalone mode', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    });
    expect(isStandaloneMode()).toBe(false);
  });

  it('detects iOS Safari and excludes Chrome on iOS', () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
    });
    expect(isIosSafari()).toBe(true);

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/120.0.0.0 Mobile/15E148 Safari/604.1',
    });
    expect(isIosSafari()).toBe(false);
  });
});
