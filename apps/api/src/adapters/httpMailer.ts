import type { MailerPort, MailMessage } from '../ports/mailer.js';

export interface HttpMailerConfig {
  provider: 'resend' | 'brevo';
  apiKey: string;
  from: string;
}

export class HttpMailerAdapter implements MailerPort {
  constructor(private readonly cfg: HttpMailerConfig) {}

  async send(message: MailMessage): Promise<{ id: string }> {
    if (this.cfg.provider === 'resend') {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.cfg.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        }),
      });
      if (!res.ok) throw new Error(`Resend error: ${res.status}`);
      const json = (await res.json()) as { id?: string };
      return { id: json.id ?? 'sent' };
    }

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': this.cfg.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: { email: this.cfg.from },
        to: [{ email: message.to }],
        subject: message.subject,
        textContent: message.text,
        ...(message.html ? { htmlContent: message.html } : {}),
      }),
    });
    if (!res.ok) throw new Error(`Brevo error: ${res.status}`);
    const json = (await res.json()) as { messageId?: string };
    return { id: json.messageId ?? 'sent' };
  }
}
