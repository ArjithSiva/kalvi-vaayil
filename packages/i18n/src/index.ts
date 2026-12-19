import en from '../locales/en.json' with { type: 'json' };
import ta from '../locales/ta.json' with { type: 'json' };

export const SUPPORTED_LANGUAGES = ['en', 'ta'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const DEFAULT_LANGUAGE: SupportedLanguage = 'en';

type Tree = { [key: string]: string | Tree };

/**
 * The web app runs i18next with `keySeparator: false` (keys such as "nav.home" are flat), so any nested
 * object in the JSON files would be unreachable and show up as raw keys. Flatten once at load time.
 */
export function flattenLocale(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[path] = value;
    else Object.assign(out, flattenLocale(value, path));
  }
  return out;
}

export const locales = { en: flattenLocale(en as Tree), ta: flattenLocale(ta as Tree) } as const;
