import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api.js';
import { useAuth } from './authContext.js';

export type LanguageCode = 'en' | 'ta';

export interface LanguageStatus {
  enabled: boolean;
  translation: boolean;
  tts: boolean;
  asr: boolean;
  activeServices?: Partial<Record<'translation' | 'tts' | 'asr', string[]>>;
}

export function useLanguageStatus() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['language-status'],
    queryFn: () => apiFetch<LanguageStatus>('/api/v1/language/status'),
    enabled: Boolean(user),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function detectSimpleLang(text: string): LanguageCode {
  return /[\u0B80-\u0BFF]/.test(text) ? 'ta' : 'en';
}

export async function translateText(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode,
) {
  return apiFetch<{ translatedText: string; serviceId: string; failedOver: boolean }>(
    '/api/v1/language/translate',
    {
      method: 'POST',
      body: JSON.stringify({ text, sourceLang, targetLang }),
    },
  );
}

export async function synthesizeSpeech(text: string, lang: LanguageCode) {
  return apiFetch<{ audioBase64: string; mimeType: string }>('/api/v1/language/tts', {
    method: 'POST',
    body: JSON.stringify({ text, lang }),
  });
}

export async function transcribeAudio(audioBase64: string, lang: LanguageCode) {
  return apiFetch<{ transcript: string }>('/api/v1/language/asr', {
    method: 'POST',
    body: JSON.stringify({
      audioBase64,
      lang,
      audioFormat: 'wav',
      samplingRate: 16000,
    }),
  });
}
