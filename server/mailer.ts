import nodemailer from 'nodemailer';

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
 * Default pluggable mailer for development. Message contents can contain credentials,
 * reset links, or verification tokens, so only a generic status is logged.
 */
class ConsoleDevMailer implements Mailer {
  async sendMail(_message: MailMessage): Promise<void> {
    if (process.env.NODE_ENV === 'production') {
      console.warn(
        '[mailer] No production mailer configured (set SMTP_HOST + SMTP_USER + SMTP_PASS + MAIL_FROM, RESEND_API_KEY + MAIL_FROM, or MAILER_WEBHOOK_URL, or call setMailer()); message not delivered.'
      );
      return;
    }
    console.info('[mailer:dev] Message generated.');
  }
}

const MAIL_API_TIMEOUT_MS = 20_000;

class ResendApiMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly endpoint = 'https://api.resend.com/emails'
  ) {}

  async sendMail(message: MailMessage): Promise<void> {
    const res = await fetch(this.endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(MAIL_API_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      }),
    });
    if (!res.ok) {
      throw new Error(`Resend API mail delivery failed with HTTP ${res.status}.`);
    }
  }
}

class SmtpMailer implements Mailer {
  private readonly transport: nodemailer.Transporter;

  constructor(
    host: string,
    port: number,
    user: string,
    pass: string,
    private readonly from: string
  ) {
    this.transport = nodemailer.createTransport({
      host,
      port,
      // Implicit TLS on 465; STARTTLS (required) on every other port.
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user, pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async sendMail(message: MailMessage): Promise<void> {
    try {
      await this.transport.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      });
    } catch (err) {
      // Never include the SMTP response text: it can echo recipient addresses.
      const code = (err as { code?: string }).code ?? 'UNKNOWN';
      throw new Error(`SMTP mail delivery failed (${code}).`);
    }
  }
}

class WebhookMailer implements Mailer {
  constructor(
    private readonly webhookUrl: string,
    private readonly bearerToken?: string
  ) {}

  async sendMail(message: MailMessage): Promise<void> {
    const res = await fetch(this.webhookUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(MAIL_API_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        ...(this.bearerToken ? { Authorization: `Bearer ${this.bearerToken}` } : {}),
      },
      body: JSON.stringify(message),
    });
    if (!res.ok) {
      throw new Error(`Webhook mail delivery failed with HTTP ${res.status}.`);
    }
  }
}

function createDefaultMailer(): Mailer {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const mailFrom = process.env.MAIL_FROM?.trim();
  if (resendKey && mailFrom) {
    return new ResendApiMailer(resendKey, mailFrom);
  }
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS;
  if (smtpHost && smtpUser && smtpPass && mailFrom) {
    const port = Number(process.env.SMTP_PORT) || 465;
    return new SmtpMailer(smtpHost, port, smtpUser, smtpPass, mailFrom);
  }
  const webhookUrl = process.env.MAILER_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    return new WebhookMailer(webhookUrl, process.env.MAILER_WEBHOOK_TOKEN?.trim() || undefined);
  }
  return new ConsoleDevMailer();
}

let activeMailer: Mailer = createDefaultMailer();

export function getMailer(): Mailer {
  return activeMailer;
}

export function setMailer(mailer: Mailer): void {
  activeMailer = mailer;
}

export function resetMailer(): void {
  activeMailer = createDefaultMailer();
}

export async function sendPasswordResetEmail(params: {
  to: string;
  recipientName: string;
  resetUrl: string;
  validMinutes: number;
}): Promise<void> {
  await getMailer().sendMail({
    to: params.to,
    subject: 'LARAS - Reset your password',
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
    subject: 'LARAS - Verify your email address',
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

export type CredentialChangeKind =
  | 'email'
  | 'password'
  | 'recovery_email'
  | 'recovery_reset'
  | 'deactivate';

function describeChangeKindId(kind: CredentialChangeKind): string {
  switch (kind) {
    case 'email':
      return 'perubahan alamat email utama';
    case 'password':
      return 'perubahan kata sandi';
    case 'recovery_email':
      return 'perubahan email pemulihan';
    case 'recovery_reset':
      return 'penghapusan email pemulihan';
    case 'deactivate':
      return 'penonaktifan akun';
  }
}

function subjectForChangeKindId(kind: CredentialChangeKind): string {
  switch (kind) {
    case 'email':
      return 'LARAS - Pemberitahuan Perubahan Alamat Email Akun';
    case 'password':
      return 'LARAS - Pemberitahuan Perubahan Kata Sandi Akun';
    case 'recovery_email':
      return 'LARAS - Pemberitahuan Perubahan Email Pemulihan Akun';
    case 'recovery_reset':
      return 'LARAS - Pemberitahuan Penghapusan Email Pemulihan Akun';
    case 'deactivate':
      return 'LARAS - Pemberitahuan Penonaktifan Akun';
  }
}

export async function sendCredentialChangeNoticeEmail(params: {
  to: string;
  recipientName: string;
  changeKind: CredentialChangeKind;
  adminDisplayName: string;
  changedAtIso: string;
  reason?: string | null;
  revertUrl: string;
  validHours?: number;
}): Promise<void> {
  const validHours = params.validHours ?? 24;
  const actionLabel = describeChangeKindId(params.changeKind);
  const lines = [
    `Halo ${params.recipientName},`,
    '',
    `Administrator (${params.adminDisplayName}) telah melakukan ${actionLabel} pada akun LARAS (laraslernen.com) Anda pada ${params.changedAtIso}.`,
  ];
  if (params.reason) {
    lines.push(`Alasan: ${params.reason}`);
  }
  lines.push(
    '',
    'Untuk menjaga keamanan akun Anda, seluruh sesi masuk aktif telah dihentikan.',
    '',
    `Jika ini bukan tindakan yang Anda harapkan atau tidak Anda setujui, segera pulihkan akun Anda melalui tautan sekali pakai berikut dalam waktu ${validHours} jam:`,
    params.revertUrl,
    '',
    `Tautan pemulihan ini hanya berlaku satu kali dan kedaluwarsa setelah ${validHours} jam.`
  );

  await getMailer().sendMail({
    to: params.to,
    subject: subjectForChangeKindId(params.changeKind),
    text: lines.join('\n'),
  });
}

export async function sendEmailChangedInfoToNewAddress(params: {
  to: string;
  recipientName: string;
  adminDisplayName: string;
  changedAtIso: string;
}): Promise<void> {
  await getMailer().sendMail({
    to: params.to,
    subject: 'LARAS - Alamat Email Akun Anda Telah Diperbarui',
    text: [
      `Halo ${params.recipientName},`,
      '',
      `Administrator (${params.adminDisplayName}) telah memperbarui alamat email utama akun LARAS (laraslernen.com) Anda ke alamat ini pada ${params.changedAtIso}.`,
      '',
      'Jika Anda tidak mengenali atau tidak meminta perubahan ini, segera hubungi administrator platform. Tautan pemulihan terpisah telah dikirimkan ke alamat email sebelumnya.',
    ].join('\n'),
  });
}

export async function sendAccountReactivatedEmail(params: {
  to: string;
  recipientName: string;
  adminDisplayName: string;
  changedAtIso: string;
  reason?: string | null;
}): Promise<void> {
  const lines = [
    `Halo ${params.recipientName},`,
    '',
    `Administrator (${params.adminDisplayName}) telah mengaktifkan kembali akun LARAS (laraslernen.com) Anda pada ${params.changedAtIso}.`,
  ];
  if (params.reason) {
    lines.push(`Alasan: ${params.reason}`);
  }
  lines.push(
    '',
    'Anda sekarang dapat masuk kembali ke akun LARAS Anda. Jika Anda tidak mengenali aktivitas ini, segera hubungi administrator platform.'
  );

  await getMailer().sendMail({
    to: params.to,
    subject: 'LARAS - Akun Anda Telah Diaktifkan Kembali',
    text: lines.join('\n'),
  });
}

/**
 * For mail sent after a change is already saved: a mail outage must not turn that success into an error.
 * Returns whether every message was handed over, so the caller can say so.
 */
export async function trySendMail(sending: Promise<void>): Promise<boolean> {
  try {
    await sending;
    return true;
  } catch (err) {
    console.error('[mailer] Message not sent.', err instanceof Error ? err.message : 'unknown error');
    return false;
  }
}
