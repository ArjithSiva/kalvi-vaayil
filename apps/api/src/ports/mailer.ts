export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  locale?: 'en' | 'ta';
}

export interface MailerPort {
  send(message: MailMessage): Promise<{ id: string }>;
}
