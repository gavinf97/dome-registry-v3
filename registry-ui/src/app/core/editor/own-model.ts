import { CopilotOptions } from '../api/types';

type OwnModel = Pick<CopilotOptions['ownModel'], 'presets' | 'customHosts'>;

export const MAX_ADDRESS = 200;
export const MAX_MODEL = 200;
const MODEL = /^[A-Za-z0-9@](?:[A-Za-z0-9/@+.:_-]*[A-Za-z0-9])?$/;
const KEY = /^[\x21-\x7e]{8,512}$/;

function parse(address: string): URL | null {
  try {
    return new URL(address.trim());
  } catch {
    return null;
  }
}

/** The name of the host a paper would go to. Empty until the address can be read. */
export function hostOf(address: string): string {
  const url = parse(address);
  return url?.protocol === 'https:' ? url.hostname : '';
}

/** The form the API compares and calls: no slash at the end. */
export const tidyAddress = (address: string): string => address.trim().replace(/\/+$/, '');

/** What is wrong with the address, or an empty text. The server checks it again. */
export function addressProblem(address: string, own: OwnModel): string {
  const text = address.trim();
  if (!text) return 'Give the API address.';
  if (text.length > MAX_ADDRESS) return `Use an address of up to ${MAX_ADDRESS} characters.`;
  const url = parse(text);
  if (!url || url.protocol !== 'https:' || !/^https:\/\//i.test(text)) return 'Give a full address that starts with https://';
  if (url.username || url.password || /^https:\/\/[^/]*@/i.test(text)) return 'Leave the name and password out of the address.';
  if (text.includes('?') || text.includes('#')) return 'Leave out what follows a ? or a # in the address.';
  const host = url.hostname;
  // A browser turns every way to write an IPv4 address into four numbers, and IPv6 has brackets.
  if (host.startsWith('[') || /^[\d.]+$/.test(host) || !host.includes('.')) return 'Give the name of the host, such as api.example.org.';
  if (/\/chat\/completions\/*$/i.test(url.pathname)) return 'Leave out /chat/completions at the end of the address.';
  if (!own.customHosts && !own.presets.some((p) => hostOf(p.baseUrl) === host)) return 'Choose one of the listed hosts.';
  return '';
}

export function modelProblem(name: string): string {
  const text = name.trim();
  if (!text) return 'Give the model name.';
  if (text.length > MAX_MODEL) return `Use a name of up to ${MAX_MODEL} characters.`;
  if (!MODEL.test(text) || text.includes('//') || text.includes('..')) return 'Write only the model name, without spaces.';
  return '';
}

export function keyProblem(key: string): string {
  if (!key.trim()) return 'Give your API key.';
  return KEY.test(key.trim()) ? '' : 'Paste the whole key, without spaces.';
}
