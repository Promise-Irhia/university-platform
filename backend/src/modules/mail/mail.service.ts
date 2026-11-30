import { Injectable, Logger } from '@nestjs/common';

export interface MailMessage { to: string; subject: string; text: string; html?: string }

/** Sends email through Brevo's API. If it is not set up, it says so in the log and does nothing. */
@Injectable()
export class MailService {
  private readonly log = new Logger('Mail');

  get configured() { return !!process.env.BREVO_API_KEY?.trim() && !!process.env.MAIL_FROM_EMAIL?.trim(); }

  /** Returns true when Brevo accepted the message. A failure never reaches the person asking, and the message itself is never logged. */
  async send(m: MailMessage): Promise<boolean> {
    if (!this.configured) { this.log.warn('Email is not set up (BREVO_API_KEY and MAIL_FROM_EMAIL). No email was sent.'); return false; }
    const g: any = globalThis;
    try {
      const res = await g.fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY!.trim(), 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: process.env.MAIL_FROM_NAME?.trim() || 'University', email: process.env.MAIL_FROM_EMAIL!.trim() },
          to: [{ email: m.to }], subject: m.subject, textContent: m.text, ...(m.html ? { htmlContent: m.html } : {}),
        }),
        signal: g.AbortSignal.timeout(10000),
      });
      if (!res.ok) { this.log.error(`Brevo refused the email (HTTP ${res.status}): ${(await res.text()).slice(0, 300)}`); return false; }
      return true;
    } catch (e: any) {
      this.log.error(`Email could not be sent: ${e?.message ?? e}`);
      return false;
    }
  }
}
