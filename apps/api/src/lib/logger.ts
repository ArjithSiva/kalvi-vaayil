import pino from 'pino';

export function createLogger(level = 'info') {
  return pino({
    level,
    base: { service: 'kalvi-api' },
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.passwordHash'],
      censor: '[REDACTED]',
    },
  });
}

export type Logger = ReturnType<typeof createLogger>;
