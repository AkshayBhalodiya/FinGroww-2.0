import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type OtpMailPurpose = 'REGISTER' | 'RESET_PASSWORD';

/**
 * Emails one-time codes through Brevo's HTTP API (BREVO_API_KEY, EMAIL_FROM). HTTP rather than SMTP because
 * free hosting plans block SMTP ports. In local development without a key, the code is only logged.
 */
@Injectable()
export class OtpMailer {
  private readonly logger = new Logger(OtpMailer.name);

  constructor(private readonly config: ConfigService) {}

  private get configured(): boolean {
    return Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM);
  }

  private get local(): boolean {
    return this.config.get<string>('appEnv', 'local') === 'local';
  }

  /** Whether a code can reach the user at all. */
  available(): boolean {
    return this.configured || this.local;
  }

  async send(to: string, code: string, purpose: OtpMailPurpose): Promise<boolean> {
    // Codes are never logged outside local development.
    if (this.local) this.logger.log(`[DEV OTP] ${to} -> ${code}`);
    if (!this.configured) return this.local;

    const subject = purpose === 'REGISTER' ? 'Your sign-up code' : 'Your password reset code';
    const minutes = Math.round(Number(process.env.OTP_EXPIRY_SECONDS ?? 300) / 60);
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY!, 'content-type': 'application/json' },
        body: JSON.stringify({
          sender: { email: process.env.EMAIL_FROM, name: 'AI Trading Desk' },
          to: [{ email: to }],
          subject,
          textContent: `${subject}: ${code}\n\nIt works for ${minutes} minutes. If you did not ask for it, ignore this email.`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) this.logger.warn(`Code email failed with status ${res.status}`);
      return res.ok;
    } catch (err) {
      this.logger.warn(`Code email failed: ${(err as Error).message}`);
      return false;
    }
  }
}
