import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** JSON with sorted keys, so the same data always gives the same bytes. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Signs data for one purpose. The purpose stops a signature being reused for another record type. */
export function sign(key: string, purpose: string, data: unknown): string {
  return createHmac('sha256', key)
    .update(`${purpose}\n${canonicalJson(data)}`)
    .digest('hex');
}

export function verify(key: string, purpose: string, data: unknown, signature: unknown): boolean {
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = Buffer.from(sign(key, purpose, data), 'hex');
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');
