/**
 * Databases the copy may read. Adding a name is a reviewed change, never a setting. `dome` is the
 * live Registry and is only ever opened by the read-only wrapper in source.ts.
 */
export const SOURCE_DATABASES = ['dome', 'dome_registry_v3_dev'] as const;
export type SourceDatabase = (typeof SOURCE_DATABASES)[number];

/** The only database these tools may write to. */
export const TARGET_DATABASE = 'dome_observatory_test_registry';

/** MongoDB refuses two names that differ only by case, so they count as the same name here. */
export function sameDatabase(a: string, b: string): boolean {
  const fold = (name: string) => name.normalize('NFKC').replace(/\s/g, '').toLowerCase();
  return fold(a) === fold(b);
}

export function assertSourceDatabase(name: unknown): SourceDatabase {
  if (typeof name === 'string' && sameDatabase(name, TARGET_DATABASE))
    throw new SafeError('The source and the target are the same database. Nothing was read.');
  const match = SOURCE_DATABASES.find((allowed) => allowed === name);
  if (!match)
    throw new SafeError(
      `The source database must be one of: ${SOURCE_DATABASES.join(', ')}. It must match exactly.`,
    );
  return match;
}

/** A message that is safe to print. It never holds an address, a document or a credential. */
export class SafeError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
    this.name = 'SafeError';
  }
}

/**
 * Driver and server messages can hold addresses, credentials or document values. Only the error
 * type and the server code are kept.
 */
export function describeError(err: unknown): string {
  if (err instanceof SafeError) return err.message;
  if (!(err instanceof Error)) return 'Unknown failure.';
  const { code, codeName } = err as { code?: unknown; codeName?: unknown };
  const parts = [/^[A-Za-z]{1,60}$/.test(err.name) ? err.name : 'Error'];
  if (typeof code === 'number' || (typeof code === 'string' && /^[A-Z_0-9]{1,40}$/.test(code)))
    parts.push(`code ${code}`);
  if (typeof codeName === 'string' && /^[A-Za-z0-9]{1,60}$/.test(codeName)) parts.push(codeName);
  return `Database or system error: ${parts.join(', ')}.`;
}
