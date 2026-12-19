import crypto from 'node:crypto';

export interface Clock {
  now(): Date;
}

export interface IdGen {
  nextId(): string;
  randomToken(bytes?: number): string;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export const systemIdGen: IdGen = {
  nextId: () => crypto.randomUUID(),
  randomToken: (bytes = 32) => crypto.randomBytes(bytes).toString('base64url'),
};
