import { Global, Module } from '@nestjs/common';
import { Alerts } from '../seams';
import { loadMailSettings, MAIL_SETTINGS } from './mail-settings';
import { MailWorker } from './mail.worker';
import { MailAlerts } from './outbox';
import { WaitingReminders } from './reminders';
import { MailTransport, SmtpTransport } from './transport';

/** Needs People and JournalDirectory from global modules. */
@Global()
@Module({
  providers: [
    { provide: MAIL_SETTINGS, useFactory: () => loadMailSettings() },
    MailAlerts,
    { provide: Alerts, useExisting: MailAlerts },
    { provide: MailTransport, useClass: SmtpTransport },
    WaitingReminders,
    MailWorker,
  ],
  exports: [Alerts],
})
export class MailModule {}
