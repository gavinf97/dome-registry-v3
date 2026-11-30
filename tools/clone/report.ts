import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/** Git ignores this folder. */
export const REPORTS = resolve(__dirname, '../../reports');

export function writeReport(name: string, content: unknown, directory = REPORTS): string {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const path = join(directory, `${name}-${stamp}-${process.pid}.json`);
  writeFileSync(path, `${JSON.stringify(content, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return directory === REPORTS ? relative(resolve(REPORTS, '..'), path) : path;
}
