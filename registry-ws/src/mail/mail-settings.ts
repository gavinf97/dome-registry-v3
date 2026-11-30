import { AppConfig } from '../config/configuration';

export interface MailSettings {
  /** An entry that has waited this long gives one reminder. */
  reminderDays: number;
  /** The hour, in UTC, when daily emails are sent. */
  digestHour: number;
}

export const MAIL_SETTINGS = Symbol('MAIL_SETTINGS');

function int(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  return value;
}

export function loadMailSettings(
  env: Record<string, string | undefined> = process.env,
): MailSettings {
  return {
    reminderDays: int(env, 'REGISTRY_REMINDER_DAYS', 7, 1, 365),
    digestHour: int(env, 'REGISTRY_DIGEST_HOUR', 6, 0, 23),
  };
}

/** The one place that decides whether an address may receive anything. */
export function mayReceive(mail: AppConfig['mail'], address: string): boolean {
  if (mail.mode === 'live') return true;
  return mail.mode === 'allowlist' && mail.allowlist.includes(address.toLowerCase());
}
