import crypto from 'node:crypto';
import type { MailerPort, MailMessage } from '../ports/mailer.js';

export class MemoryMailerAdapter implements MailerPort {
  public readonly sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<{ id: string }> {
    this.sent.push(message);
    return { id: crypto.randomUUID() };
  }
}
