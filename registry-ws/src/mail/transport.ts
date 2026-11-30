import { Inject, Injectable } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { Email } from './templates';

export interface OutgoingMail extends Email {
  to: string;
  /** The same for every attempt, so a mail program can drop a repeat. */
  messageId: string;
}

export abstract class MailTransport {
  abstract readonly ready: boolean;
  abstract send(mail: OutgoingMail): Promise<void>;
  abstract close(): void;
}

/** Hosts reached without leaving this machine or its Docker network. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'mailpit']);

@Injectable()
export class SmtpTransport extends MailTransport {
  private transporter?: Transporter;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    super();
  }

  get ready(): boolean {
    return this.config.mail.mode !== 'off' && Boolean(this.config.mail.host);
  }

  async send(mail: OutgoingMail): Promise<void> {
    const { from } = this.config.mail;
    this.transporter ??= createTransport(smtpOptions(this.config.mail));
    await this.transporter.sendMail({
      from,
      to: { name: '', address: mail.to },
      envelope: { from: senderAddress(from), to: [mail.to] },
      messageId: mail.messageId,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: { 'Auto-Submitted': 'auto-generated' },
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  close(): void {
    this.transporter?.close();
    this.transporter = undefined;
  }
}

export function senderAddress(from: string): string {
  return /<([^<>\s]+)>\s*$/.exec(from)?.[1] ?? from.trim();
}

/** Plain SMTP is allowed only for a local host. Anything else must use TLS with a valid certificate. */
export function smtpOptions(mail: AppConfig['mail']) {
  const host = (mail.host ?? '').toLowerCase();
  const local = LOCAL_HOSTS.has(host);
  return {
    host,
    port: mail.port,
    secure: mail.port === 465,
    requireTLS: !local && mail.port !== 465,
    ignoreTLS: local && mail.port !== 465,
    auth: mail.user ? { user: mail.user, pass: mail.password ?? '' } : undefined,
    tls: { minVersion: 'TLSv1.2' as const },
    // Well under the worker's lease, so a slow server cannot cause a second send.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  };
}
