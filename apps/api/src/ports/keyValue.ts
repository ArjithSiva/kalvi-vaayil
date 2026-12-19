export interface KeyValuePort {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  /**
   * Atomically increments a counter and returns the new value.
   * The TTL is applied only when the counter is created (fixed window), so
   * repeated calls never extend the window.
   */
  incr(key: string, ttlSeconds: number): Promise<number>;
  ping(): Promise<boolean>;
}
