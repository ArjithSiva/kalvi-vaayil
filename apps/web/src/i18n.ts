import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import enRaw from '@kalvi/i18n/locales/en';

export type SupportedLanguage = 'en' | 'ta';
const DEFAULT_LANGUAGE: SupportedLanguage = 'en';
const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = ['en', 'ta'];
const STORAGE_KEY = 'kv_lang';

type Tree = { [key: string]: string | Tree };

/** Flatten nested JSON objects so flat i18next keys (e.g. "nav.home") resolve correctly. */
function flattenLocale(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[path] = value;
    else Object.assign(out, flattenLocale(value, path));
  }
  return out;
}

const enFlat = flattenLocale(enRaw as Tree);

function detectLanguage(): SupportedLanguage {
  if (typeof window === 'undefined') return DEFAULT_LANGUAGE;
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === 'en' || saved === 'ta') return saved;
  const browser = window.navigator.language?.slice(0, 2);
  return browser === 'ta' ? 'ta' : DEFAULT_LANGUAGE;
}

// Keep English in the entry bundle and lazy-load Tamil only when selected/detected.
const lazyLocaleBackend: BackendModule = {
  type: 'backend',
  init() {
    // No initialization needed.
  },
  read(language, _namespace, callback) {
    if (language === 'en') {
      callback(null, enFlat);
      return;
    }
    if (language === 'ta') {
      void import('@kalvi/i18n/locales/ta')
        .then((mod) => callback(null, flattenLocale(mod.default as Tree)))
        .catch((err) => callback(err instanceof Error ? err : new Error(String(err)), null));
      return;
    }
    callback(null, {});
  },
};

void i18n
  .use(lazyLocaleBackend)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: enFlat },
    },
    partialBundledLanguages: true,
    lng: detectLanguage(),
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: [...SUPPORTED_LANGUAGES],
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
  });

i18n.on('languageChanged', (lng) => {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng;
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, lng);
  }
});

// Set <html lang> for the initial language too (the languageChanged event may fire before this listener exists)
if (typeof document !== 'undefined') {
  document.documentElement.lang = i18n.language || DEFAULT_LANGUAGE;
}

export { i18n };
