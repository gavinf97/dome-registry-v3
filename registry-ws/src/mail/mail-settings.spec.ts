import { AppConfig } from '../config/configuration';
import { loadMailSettings, mayReceive } from './mail-settings';
import { backoffMs, errorCode } from './mail.worker';
import { nextDigest } from './outbox';
import { senderAddress, smtpOptions } from './transport';

const mail = (over: Partial<AppConfig['mail']>): AppConfig['mail'] => ({
  mode: 'allowlist',
  host: 'mailpit',
  port: 1025,
  from: 'DOME Registry <noreply@example.org>',
  allowlist: ['ok@example.org'],
  ...over,
});

describe('mail settings', () => {
  it('sends only to the allowlist', () => {
    expect(mayReceive(mail({}), 'OK@example.org')).toBe(true);
    expect(mayReceive(mail({}), 'other@example.org')).toBe(false);
    expect(mayReceive(mail({ allowlist: [] }), 'ok@example.org')).toBe(false);
    expect(mayReceive(mail({ mode: 'off' }), 'ok@example.org')).toBe(false);
  });

  it('uses TLS for any host that is not local', () => {
    expect(smtpOptions(mail({ host: 'mailpit' }))).toMatchObject({ requireTLS: false });
    expect(smtpOptions(mail({ host: 'smtp.example.org', port: 587 }))).toMatchObject({
      requireTLS: true,
      ignoreTLS: false,
    });
    expect(smtpOptions(mail({ host: 'smtp.example.org', port: 465 }))).toMatchObject({
      secure: true,
    });
    expect(smtpOptions(mail({ host: 'mailpit.example.org' }))).toMatchObject({ requireTLS: true });
  });

  it('reads the sender address', () => {
    expect(senderAddress('DOME Registry <noreply@example.org>')).toBe('noreply@example.org');
    expect(senderAddress('noreply@example.org')).toBe('noreply@example.org');
  });

  it('checks its numbers', () => {
    expect(loadMailSettings({})).toEqual({ reminderDays: 7, digestHour: 6 });
    expect(() => loadMailSettings({ REGISTRY_REMINDER_DAYS: '0' })).toThrow('REMINDER');
    expect(() => loadMailSettings({ REGISTRY_DIGEST_HOUR: '24' })).toThrow('DIGEST');
  });

  it('waits longer after each failure, to a limit', () => {
    expect([1, 2, 3, 20].map(backoffMs)).toEqual([60_000, 120_000, 240_000, 3_600_000]);
  });

  it('keeps only codes from a mail fault', () => {
    const err = Object.assign(new Error('550 <a@example.org> refused'), {
      code: 'EENVELOPE',
      responseCode: 550,
    });
    expect(errorCode(err)).toBe('EENVELOPE 550');
    expect(errorCode({ code: 'a@example.org' })).toBe('FAULT');
    expect(errorCode(null)).toBe('FAULT');
  });

  it('puts the daily email on the next day when today is too close', () => {
    expect(nextDigest(new Date('2030-01-01T05:00:00Z'), 6).toISOString()).toBe(
      '2030-01-01T06:00:00.000Z',
    );
    expect(nextDigest(new Date('2030-01-01T05:58:00Z'), 6).toISOString()).toBe(
      '2030-01-02T06:00:00.000Z',
    );
  });
});
