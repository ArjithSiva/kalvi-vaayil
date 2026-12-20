import { AppError } from '../lib/errors.js';
import type {
  AsrRequest,
  AsrResponse,
  BhashiniPort,
  BhashiniStatus,
  BhashiniTask,
  LanguageCode,
  TranslateRequest,
  TranslateResponse,
  TtsRequest,
  TtsResponse,
} from '../ports/bhashini.js';
import type { KeyValuePort } from '../ports/keyValue.js';

const ULCA_PIPELINE_ENDPOINT =
  'https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline';
const CONFIG_CACHE_TTL_SECONDS = 3600;
const REQUEST_TIMEOUT_MS = 15_000;

interface CachedCandidate {
  serviceId: string;
  callbackUrl: string;
  authHeaderName: string;
  authHeaderValue: string;
}

interface UlcaPipelineResponse {
  pipelineId?: string;
  pipelineInferenceAPIEndPoint?: {
    callbackUrl?: string;
    inferenceApiKey?: {
      name?: string;
      value?: string;
    };
  };
  pipelineResponseConfig?: Array<{
    taskType?: string;
    config?: Array<{
      serviceId?: string;
      modelId?: string;
      language?: {
        sourceLanguage?: string;
        targetLanguage?: string;
      };
    }>;
  }>;
  pipelineSearchResponse?: Array<{
    pipelineId?: string;
  }>;
}

interface DhruvaComputeResponse {
  pipelineResponse?: Array<{
    taskType?: string;
    output?: Array<{
      source?: string;
      target?: string;
    }>;
    audio?: Array<{
      audioContent?: string;
    }>;
  }>;
}

export class DisabledBhashiniAdapter implements BhashiniPort {
  isEnabled(): boolean {
    return false;
  }

  async getStatus(): Promise<BhashiniStatus> {
    return { enabled: false, translation: false, tts: false, asr: false };
  }

  private disabled(): never {
    throw new AppError({
      status: 503,
      code: 'LANGUAGE_SERVICE_DISABLED',
      title: 'Language service unavailable',
      message: 'Bhashini translation and speech services are not configured.',
    });
  }

  async translate(): Promise<TranslateResponse> {
    return this.disabled();
  }

  async tts(): Promise<TtsResponse> {
    return this.disabled();
  }

  async asr(): Promise<AsrResponse> {
    return this.disabled();
  }
}

export interface UlcaBhashiniOptions {
  userId: string;
  apiKey: string;
  pipelineId?: string;
  keyValue: KeyValuePort;
  fetchImpl?: typeof fetch;
}

function buildLanguageObj(task: BhashiniTask, sourceLang: LanguageCode, targetLang?: LanguageCode) {
  if (task === 'translation') {
    return {
      sourceLanguage: sourceLang,
      targetLanguage: targetLang ?? (sourceLang === 'en' ? 'ta' : 'en'),
    };
  }
  return { sourceLanguage: sourceLang };
}

function stripBearerIfAccidentallyPresent(_name: string, value: string): string {
  // Dhruva compute expects the raw key value; never prepend "Bearer ".
  return value.trim();
}

export class UlcaBhashiniAdapter implements BhashiniPort {
  private readonly userId: string;
  private readonly apiKey: string;
  private readonly configuredPipelineId?: string;
  private readonly kv: KeyValuePort;
  private readonly fetchFn: typeof fetch;
  private readonly activeServices: Partial<Record<BhashiniTask, string[]>> = {};

  constructor(opts: UlcaBhashiniOptions) {
    this.userId = opts.userId;
    this.apiKey = opts.apiKey;
    this.configuredPipelineId = opts.pipelineId?.trim() || undefined;
    this.kv = opts.keyValue;
    this.fetchFn = opts.fetchImpl ?? fetch;
  }

  isEnabled(): boolean {
    return Boolean(this.userId && this.apiKey);
  }

  async getStatus(): Promise<BhashiniStatus> {
    return {
      enabled: true,
      translation: true,
      tts: true,
      asr: true,
      activeServices:
        Object.keys(this.activeServices).length > 0 ? { ...this.activeServices } : undefined,
    };
  }

  private cacheKey(task: BhashiniTask, sourceLang: LanguageCode, targetLang?: LanguageCode) {
    return `bhashini:cfg:${task}:${sourceLang}:${targetLang ?? 'none'}`;
  }

  private async postJson<T>(
    url: string,
    headers: Record<string, string>,
    body: unknown,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  private extractCandidates(task: BhashiniTask, data: UlcaPipelineResponse): CachedCandidate[] {
    const endpoint = data.pipelineInferenceAPIEndPoint;
    const callbackUrl = endpoint?.callbackUrl?.trim();
    const authHeaderName = endpoint?.inferenceApiKey?.name?.trim();
    const authHeaderValue = endpoint?.inferenceApiKey?.value?.trim();
    if (!callbackUrl || !authHeaderName || !authHeaderValue) return [];

    const taskBlock = data.pipelineResponseConfig?.find((b) => b.taskType === task);
    const configs = taskBlock?.config ?? [];
    const candidates: CachedCandidate[] = [];
    for (const cfg of configs) {
      if (cfg.serviceId) {
        candidates.push({
          serviceId: cfg.serviceId,
          callbackUrl,
          authHeaderName,
          authHeaderValue: stripBearerIfAccidentallyPresent(authHeaderName, authHeaderValue),
        });
      }
    }
    return candidates;
  }

  /**
   * 3-step live discovery:
   * 1. When no BHASHINI_PIPELINE_ID is set, send a Pipeline Search call without a hardcoded ID.
   * 2. If search returns candidate pipelineIds without inline config, run Pipeline Config calls.
   * 3. Return all discovered live serviceId candidates and cache in KeyValuePort.
   */
  private async discoverCandidates(
    task: BhashiniTask,
    sourceLang: LanguageCode,
    targetLang: LanguageCode | undefined,
    forceRefresh = false,
  ): Promise<CachedCandidate[]> {
    const key = this.cacheKey(task, sourceLang, targetLang);
    if (!forceRefresh) {
      const cachedRaw = await this.kv.get(key);
      if (cachedRaw) {
        try {
          const parsed = JSON.parse(cachedRaw) as CachedCandidate[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        } catch {
          // Ignore corrupted cache entry and re-discover.
        }
      }
    }

    const language = buildLanguageObj(task, sourceLang, targetLang);
    const authHeaders = {
      userID: this.userId,
      ulcaApiKey: this.apiKey,
    };

    const requestBody: Record<string, unknown> = {
      pipelineTasks: [{ taskType: task, config: { language } }],
    };
    if (this.configuredPipelineId) {
      requestBody.pipelineRequestConfig = { pipelineId: this.configuredPipelineId };
    }

    // Step 1: Pipeline Search (or direct Pipeline Config when env override is set)
    const searchRes = await this.postJson<UlcaPipelineResponse>(
      ULCA_PIPELINE_ENDPOINT,
      authHeaders,
      requestBody,
    );

    const candidates = this.extractCandidates(task, searchRes);

    // Step 2: If search returned pipeline IDs without inline config, query each discovered pipelineId
    if (candidates.length === 0 && !this.configuredPipelineId) {
      const discoveredIds = (searchRes.pipelineSearchResponse ?? [])
        .map((p) => p.pipelineId)
        .filter((id): id is string => Boolean(id));

      for (const pid of discoveredIds) {
        try {
          const cfgRes = await this.postJson<UlcaPipelineResponse>(
            ULCA_PIPELINE_ENDPOINT,
            authHeaders,
            {
              pipelineTasks: [{ taskType: task, config: { language } }],
              pipelineRequestConfig: { pipelineId: pid },
            },
          );
          candidates.push(...this.extractCandidates(task, cfgRes));
        } catch {
          // Continue checking next discovered pipeline.
        }
      }
    }

    if (candidates.length === 0) {
      throw new AppError({
        status: 503,
        code: 'BHASHINI_NO_PIPELINE',
        title: 'No language pipeline available',
        message: `No active Bhashini pipeline found for ${task}.`,
      });
    }

    this.activeServices[task] = candidates.map((c) => c.serviceId);
    await this.kv.set(key, JSON.stringify(candidates), CONFIG_CACHE_TTL_SECONDS);
    return candidates;
  }

  private async runWithFailover<T>(
    task: BhashiniTask,
    sourceLang: LanguageCode,
    targetLang: LanguageCode | undefined,
    exec: (candidate: CachedCandidate) => Promise<T>,
  ): Promise<{ result: T; serviceId: string; failedOver: boolean }> {
    const key = this.cacheKey(task, sourceLang, targetLang);
    let lastError: unknown;
    let attemptIndex = 0;

    for (const forceRefresh of [false, true]) {
      let candidates: CachedCandidate[];
      try {
        candidates = await this.discoverCandidates(task, sourceLang, targetLang, forceRefresh);
      } catch (err) {
        lastError = err;
        continue;
      }

      for (const candidate of candidates) {
        try {
          const result = await exec(candidate);
          return { result, serviceId: candidate.serviceId, failedOver: attemptIndex > 0 };
        } catch (err) {
          lastError = err;
          attemptIndex += 1;
        }
      }

      // All candidates from this discovery failed: clear cache and re-discover once.
      await this.kv.del(key);
    }

    throw new AppError({
      status: 502,
      code: 'BHASHINI_UPSTREAM_FAILED',
      title: 'Language service failed',
      message:
        lastError instanceof Error ? lastError.message : 'All Bhashini services failed to respond.',
    });
  }

  async translate(req: TranslateRequest): Promise<TranslateResponse> {
    if (req.sourceLang === req.targetLang) {
      return {
        translatedText: req.text,
        sourceLang: req.sourceLang,
        targetLang: req.targetLang,
        serviceId: 'passthrough',
        failedOver: false,
      };
    }

    const { result, serviceId, failedOver } = await this.runWithFailover(
      'translation',
      req.sourceLang,
      req.targetLang,
      async (candidate) => {
        const res = await this.postJson<DhruvaComputeResponse>(
          candidate.callbackUrl,
          { [candidate.authHeaderName]: candidate.authHeaderValue },
          {
            pipelineTasks: [
              {
                taskType: 'translation',
                config: {
                  language: { sourceLanguage: req.sourceLang, targetLanguage: req.targetLang },
                  serviceId: candidate.serviceId,
                },
              },
            ],
            inputData: {
              input: [{ source: req.text }],
            },
          },
        );
        const target = res.pipelineResponse?.[0]?.output?.[0]?.target;
        if (typeof target !== 'string' || target.length === 0) {
          throw new Error('Empty translation output');
        }
        return target;
      },
    );

    return {
      translatedText: result,
      sourceLang: req.sourceLang,
      targetLang: req.targetLang,
      serviceId,
      failedOver,
    };
  }

  async tts(req: TtsRequest): Promise<TtsResponse> {
    const { result, serviceId, failedOver } = await this.runWithFailover(
      'tts',
      req.lang,
      undefined,
      async (candidate) => {
        const res = await this.postJson<DhruvaComputeResponse>(
          candidate.callbackUrl,
          { [candidate.authHeaderName]: candidate.authHeaderValue },
          {
            pipelineTasks: [
              {
                taskType: 'tts',
                config: {
                  language: { sourceLanguage: req.lang },
                  serviceId: candidate.serviceId,
                  gender: req.gender ?? 'female',
                  samplingRate: 22050,
                  audioFormat: 'wav',
                },
              },
            ],
            inputData: {
              input: [{ source: req.text }],
            },
          },
        );
        const audio = res.pipelineResponse?.[0]?.audio?.[0]?.audioContent;
        if (typeof audio !== 'string' || audio.length === 0) {
          throw new Error('Empty TTS audio output');
        }
        return audio;
      },
    );

    return {
      audioBase64: result,
      mimeType: 'audio/wav',
      lang: req.lang,
      serviceId,
      failedOver,
    };
  }

  async asr(req: AsrRequest): Promise<AsrResponse> {
    const { result, serviceId, failedOver } = await this.runWithFailover(
      'asr',
      req.lang,
      undefined,
      async (candidate) => {
        const res = await this.postJson<DhruvaComputeResponse>(
          candidate.callbackUrl,
          { [candidate.authHeaderName]: candidate.authHeaderValue },
          {
            pipelineTasks: [
              {
                taskType: 'asr',
                config: {
                  language: { sourceLanguage: req.lang },
                  serviceId: candidate.serviceId,
                  audioFormat: req.audioFormat ?? 'wav',
                  samplingRate: req.samplingRate ?? 16000,
                },
              },
            ],
            inputData: {
              audio: [{ audioContent: req.audioBase64 }],
            },
          },
        );
        const transcript = res.pipelineResponse?.[0]?.output?.[0]?.source;
        if (typeof transcript !== 'string') {
          throw new Error('Empty ASR transcript output');
        }
        return transcript;
      },
    );

    return {
      transcript: result,
      lang: req.lang,
      serviceId,
      failedOver,
    };
  }
}
