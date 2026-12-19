/** Locale-aware date/time formatting that follows the app language (not the browser's). */
function locale(lang: string): string {
  return lang.startsWith('ta') ? 'ta-IN' : 'en-IN';
}

export function formatDateTime(iso: string, lang: string): string {
  return new Date(iso).toLocaleString(locale(lang), { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatDate(iso: string, lang: string): string {
  return new Date(iso).toLocaleDateString(locale(lang), { dateStyle: 'medium' });
}

/** Meeting links come from organizers: only ever render http(s) URLs as links. */
export function safeHttpUrl(value: string | undefined | null): string | null {
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : null;
}
