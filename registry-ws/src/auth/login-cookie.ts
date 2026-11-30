import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

export const LOGIN_MINUTES = 10;

export interface LoginState {
  /** Names this attempt, so it can be used once. */
  id: string;
  provider: string;
  state: string;
  nonce: string;
  verifier?: string;
  returnTo: string;
  /** For adding a login: the session that asked for it. */
  linkSession?: string;
  expires: number;
}

const AAD = Buffer.from('registry-login-v1');
const keyFor = (sessionKey: string): Buffer =>
  Buffer.from(hkdfSync('sha256', sessionKey, '', 'registry login cookie v1', 32));

/** Encrypted and authenticated with AES-256-GCM under a key derived for this cookie only. */
export function sealLogin(sessionKey: string, state: LoginState): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(sessionKey), iv);
  cipher.setAAD(AAD);
  const body = Buffer.concat([cipher.update(JSON.stringify(state), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openLogin(sessionKey: string, value: unknown, now = Date.now()): LoginState | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  const raw = Buffer.from(value, 'base64url');
  if (raw.length < 29) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyFor(sessionKey), raw.subarray(0, 12));
    decipher.setAAD(AAD);
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    const state = JSON.parse(text.toString('utf8')) as LoginState;
    return state.expires > now ? state : null;
  } catch {
    return null;
  }
}

/** Remembers which login attempts were used, until they would have expired anyway. */
export class UsedLogins {
  private readonly used = new Map<string, number>();

  /** True the first time, false after that. */
  take(id: string, expires: number, now = Date.now()): boolean {
    for (const [key, until] of this.used) if (until <= now) this.used.delete(key);
    if (this.used.has(id)) return false;
    this.used.set(id, expires);
    return true;
  }
}
