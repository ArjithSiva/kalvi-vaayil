import { describe, expect, it } from 'vitest';
import { DEFAULT_LANGUAGE, locales, SUPPORTED_LANGUAGES } from '@kalvi/i18n';

describe('web i18n wiring', () => {
  it('loads English and Tamil app names', () => {
    expect(SUPPORTED_LANGUAGES).toEqual(['en', 'ta']);
    expect(locales[DEFAULT_LANGUAGE]['app.name']).toBe('Kalvi Vaayil');
    expect(locales.ta['app.name']).toBe('கல்வி வாயில்');
  });
});
