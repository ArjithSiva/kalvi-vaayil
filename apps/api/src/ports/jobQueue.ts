export interface JobRecord<TPayload = Record<string, unknown>> {
  id: string;
  type: string;
  payload: TPayload;
  status: 'pending' | 'processing' | 'completed' | 'dead_letter';
  attempts: number;
  maxAttempts: number;
  runAt: Date;
  lastError?: string;
}

export interface JobQueuePort {
  enqueue(
    type: string,
    payload: Record<string, unknown>,
    options?: { maxAttempts?: number; delayMs?: number },
  ): Promise<string>;
  claimNext(workerId: string, types?: string[], leaseMs?: number): Promise<JobRecord | null>;
  complete(jobId: string): Promise<void>;
  fail(jobId: string, errorMessage: string): Promise<void>;
}
