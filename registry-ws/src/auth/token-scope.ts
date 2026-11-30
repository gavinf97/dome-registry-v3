/**
 * What a personal API token may call. A token drafts entries for its owner and does nothing else.
 * Anything missing here is refused, so a new route is closed to tokens until it is added.
 */
const ID = '[A-Za-z0-9_-]{1,64}';
const ALLOWED: [method: string, path: RegExp][] = [
  ['GET', new RegExp(`^/api/entries(/${ID}(/(working|schema\\.json|trail|compare))?)?/?$`)],
  ['GET', new RegExp(`^/api/entries/${ID}/versions/\\d{1,6}/?$`)],
  ['GET', /^\/api\/my\/entries\/?$/],
  ['GET', new RegExp(`^/api/journals(/${ID})?/?$`)],
  ['GET', /^\/api\/(stats|health|health\/ready)\/?$/],
  ['POST', /^\/api\/resolve\/?$/],
  ['POST', /^\/api\/entries\/?$/],
  ['PATCH', new RegExp(`^/api/entries/${ID}/working/?$`)],
];

export function tokenMayCall(method: string, originalUrl: string): boolean {
  const path = originalUrl.split(/[?#]/, 1)[0]!;
  return ALLOWED.some(([m, re]) => m === method.toUpperCase() && re.test(path));
}
