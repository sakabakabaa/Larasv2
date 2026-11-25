export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  sendMail(message: MailMessage): Promise<void>;
}

/**
 * Default pluggable mailer for development: logs outbound transactional email links
 * to the server console without persisting secrets or leaking tokens in API responses.
 */
class ConsoleDevMailer implements Mailer {
  async sendMail(message: MailMessage): Promise<void> {
    if (process.env.NODE_ENV === 'production') {
      // In production, operators should register a real SMTP/API transport via setMailer().
      console.warn(`[mailer] No production mailer configured; message to ${message.to} (${message.subject}) not delivered.`);
      return;
    }
    console.info(
      `\n[mailer:dev] To: ${message.to}\n[mailer:dev] Subject: ${message.subject}\n${message.text}\n`
    );
  }
}

let activeMailer: Mailer = new ConsoleDevMailer();

export function getMailer(): Mailer {
  return activeMailer;
}

export function setMailer(mailer: Mailer): void {
  activeMailer = mailer;
}

export function resetMailer(): void {
  activeMailer = new ConsoleDevMailer();
}

export async function sendPasswordResetEmail(params: {
  to: string;
  recipientName: string;
  resetUrl: string;
  validMinutes: number;
}): Promise<void> {
  await getMailer().sendMail({
    to: params.to,
    subject: 'LARAS — Reset your password',
    text: [
      `Hi ${params.recipientName},`,
      '',
      `Use this single-use link within ${params.validMinutes} minutes to reset your LARAS (laraslernen.com) password:`,
      params.resetUrl,
      '',
      'If you did not request a password reset, you can safely ignore this email.',
    ].join('\n'),
  });
}

export async function sendEmailVerificationEmail(params: {
  to: string;
  recipientName: string;
  verifyUrl: string;
  validMinutes: number;
  purpose: 'recovery_email' | 'primary_email';
}): Promise<void> {
  const label = params.purpose === 'recovery_email' ? 'recovery email' : 'email address';
  await getMailer().sendMail({
    to: params.to,
    subject: 'LARAS — Verify your email address',
    text: [
      `Hi ${params.recipientName},`,
      '',
      `Click this single-use link within ${params.validMinutes} minutes to verify your ${label} on LARAS (laraslernen.com):`,
      params.verifyUrl,
      '',
      'Your recovery email cannot be used for password resets until it has been verified.',
    ].join('\n'),
  });
}
