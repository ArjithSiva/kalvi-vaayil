import type { KeyValuePort } from '../ports/keyValue.js';

export interface UpstashConfig {
  restUrl: string;
  restToken: string;
}

/**
 * Stateless Upstash Redis REST adapter implementing KeyValuePort.
 * Works across horizontally scaled API instances with zero persistent TCP sockets.
 */
export class UpstashKeyValueAdapter implements KeyValuePort {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(config: UpstashConfig) {
    this.baseUrl = config.restUrl.replace(/\/+$/, '');
    this.token = config.restToken;
  }

  private async exec<T>(command: Array<string | number>): Promise<T> {
    const res = await fetch(this.baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
    });
    if (!res.ok) {
      throw new Error(`Upstash Redis HTTP ${res.status}`);
    }
    const json = (await res.json()) as { result: T; error?: string };
    if (json.error) {
      throw new Error(`Upstash Redis error: ${json.error}`);
    }
    return json.result;
  }

  async get(key: string): Promise<string | null> {
    const result = await this.exec<string | null>(['GET', key]);
    return typeof result === 'string' ? result : null;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds && ttlSeconds > 0) {
      await this.exec(['SET', key, value, 'EX', Math.ceil(ttlSeconds)]);
    } else {
      await this.exec(['SET', key, value]);
    }
  }

  async incr(key: string, ttlSeconds: number): Promise<number> {
    // SET NX EX guarantees the key always has a TTL before it is incremented.
    await this.exec(['SET', key, 0, 'EX', Math.max(1, Math.ceil(ttlSeconds)), 'NX']);
    return this.exec<number>(['INCR', key]);
  }

  async del(key: string): Promise<void> {
    await this.exec(['DEL', key]);
  }

  async ping(): Promise<boolean> {
    try {
      const result = await this.exec<string>(['PING']);
      return result === 'PONG';
    } catch {
      return false;
    }
  }
}
