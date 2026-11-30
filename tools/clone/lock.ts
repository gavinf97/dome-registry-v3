import { closeSync, openSync, unlinkSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SafeError } from './names';

/** Stops two runs on one machine. Across machines, the target must be empty and create is refused twice. */
export function takeLock(tool: string, directory = tmpdir()): () => void {
  const path = join(directory, `dome-registry-v3-${tool}.lock`);
  let fd: number;
  try {
    fd = openSync(path, 'wx', 0o600);
  } catch {
    throw new SafeError(
      `Another ${tool} run holds the lock ${path}. If no run is active, look at the last report and then remove that file.`,
    );
  }
  writeSync(fd, `${process.pid}\n`);
  closeSync(fd);
  return () => unlinkSync(path);
}
