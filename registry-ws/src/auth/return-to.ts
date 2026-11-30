const MAX_LENGTH = 512;

function hasUnsafeCharacter(text: string): boolean {
  if (text.includes('\\')) return true;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029)
      return true;
  }
  return false;
}

/** A page path on this site, or the fallback. The value reaches a Location header. */
export function safeReturnTo(raw: unknown, fallback = '/'): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_LENGTH) return fallback;
  let text = raw;
  // Browsers and proxies may decode more than once, so every layer is checked.
  for (let layer = 0; ; layer++) {
    if (hasUnsafeCharacter(text) || !text.startsWith('/')) return fallback;
    const path = text.split(/[?#]/, 1)[0]!;
    if (path.includes('//') || path.split('/').some((part) => part === '.' || part === '..'))
      return fallback;
    if (/^\/api(\/|$)/i.test(path)) return fallback;
    let decoded: string;
    try {
      decoded = decodeURIComponent(text);
    } catch {
      return fallback;
    }
    if (decoded === text) break;
    if (layer === 3) return fallback;
    text = decoded;
  }
  const base = 'https://registry.invalid';
  const url = new URL(raw, base);
  return url.origin === base ? url.pathname + url.search + url.hash : fallback;
}
