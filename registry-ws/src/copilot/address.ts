/** The address of a model API that a person typed. registry-copilot holds the same rule. */
export const MAX_ADDRESS = 200;
const SUFFIX = '/chat/completions';

/** https, a name of two labels or more that ends in letters, port 443, and a plain path. */
export const ADDRESS_SHAPE =
  /^https:\/\/((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})(?::443)?((?:\/[A-Za-z0-9._~@:+-]+)*)$/;

/** Names that belong to local networks. The proxy refuses them too. */
export const LOCAL_NAMES: ReadonlySet<string> = new Set(
  'local localhost localdomain internal intranet private lan home corp arpa onion test invalid alt'.split(
    ' ',
  ),
);

export interface ModelAddress {
  host: string;
  /** Without a final slash. `/chat/completions` is added when it is called. */
  base: string;
}

/** One pattern and no URL parser, so that no two parsers can read an address differently. */
export function parseAddress(typed: string): ModelAddress | null {
  let text = typed.trim();
  if (text.length > MAX_ADDRESS || !/^[\x21-\x7e]+$/.test(text)) return null;
  text = text.replace(/\/+$/, '');
  if (text.endsWith(SUFFIX)) text = text.slice(0, -SUFFIX.length).replace(/\/+$/, '');
  const parts = /^([^/]*:\/\/[^/]*)(.*)$/.exec(text);
  if (!parts) return null;
  const match = ADDRESS_SHAPE.exec(parts[1]!.toLowerCase() + parts[2]!);
  if (!match) return null;
  const [, host, path] = match as unknown as [string, string, string];
  if (LOCAL_NAMES.has(host.slice(host.lastIndexOf('.') + 1))) return null;
  if (path.split('/').some((part) => part === '.' || part === '..')) return null;
  return { host, base: `https://${host}${path}` };
}
