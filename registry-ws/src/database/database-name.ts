/**
 * The only databases this service may open. Other projects share the lab server, including the
 * live Registry and the Observatory. Adding a name here is a reviewed change, never a setting.
 */
export const ALLOWED_DATABASES = [
  'dome_registry_v3_dev',
  'dome_observatory_test_registry',
] as const;
export type AllowedDatabase = (typeof ALLOWED_DATABASES)[number];

export function assertAllowedDatabase(name: unknown): AllowedDatabase {
  const match = ALLOWED_DATABASES.find((allowed) => allowed === name);
  if (!match) throw new Error('REGISTRY_DB_NAME is not a database this service may open');
  return match;
}

/**
 * The URI may name a host and options, and nothing else. A database in the path could disagree
 * with REGISTRY_DB_NAME, so it is refused. The message never repeats the URI.
 */
export function assertSafeUri(uri: string): string {
  const match = /^mongodb:\/\/([^/?]+)(?:\/([^?]*))?(?:\?(.*))?$/.exec(uri);
  if (!match) throw new Error('REGISTRY_DB_URI must start with mongodb:// and name one host');
  if (match[1]?.includes(',')) throw new Error('REGISTRY_DB_URI must name a single host');
  if (match[2]) throw new Error('REGISTRY_DB_URI must not contain a database name');
  return uri;
}
