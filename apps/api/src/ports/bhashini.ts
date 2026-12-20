export type LanguageCode = 'en' | 'ta';

export type BhashiniTask = 'translation' | 'tts' | 'asr';

export interface BhashiniStatus {
  enabled: boolean;
  translation: boolean;
  tts: boolean;
  asr: boolean;
  activeServices?: Partial<Record<BhashiniTask, string[]>>;
}

export interface TranslateRequest {
  text: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
}

export interface TranslateResponse {
  translatedText: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  serviceId: string;
  failedOver: boolean;
}

export interface TtsRequest {
  text: string;
  lang: LanguageCode;
  gender?: 'male' | 'female';
}

export interface TtsResponse {
  audioBase64: string;
  mimeType: string;
  lang: LanguageCode;
  serviceId: string;
  failedOver: boolean;
}

export interface AsrRequest {
  audioBase64: string;
  lang: LanguageCode;
  audioFormat?: 'wav' | 'flac' | 'ogg';
  samplingRate?: number;
}

export interface AsrResponse {
  transcript: string;
  lang: LanguageCode;
  serviceId: string;
  failedOver: boolean;
}

export interface BhashiniPort {
  isEnabled(): boolean;
  getStatus(): Promise<BhashiniStatus>;
  translate(req: TranslateRequest): Promise<TranslateResponse>;
  tts(req: TtsRequest): Promise<TtsResponse>;
  asr(req: AsrRequest): Promise<AsrResponse>;
}
