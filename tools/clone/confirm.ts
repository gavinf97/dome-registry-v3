import { createInterface } from 'node:readline/promises';
import { SafeError, TARGET_DATABASE } from './names';

/**
 * For `migrate` only. The maintainer allowed an agent to confirm writes to the test database on
 * 30 November 2026, after a yes in the current conversation. The name must match exactly.
 */
export function confirmByName(name: string): () => Promise<void> {
  return async () => {
    if (name !== TARGET_DATABASE)
      throw new SafeError('The name did not match. Nothing was written.');
  };
}

/** Asks a person to type the target name. A pipe or an agent shell has no terminal and is refused. */
export async function confirmOnTerminal(): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new SafeError('A person must confirm this in a terminal. Nothing was written.');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string>((resolve) => {
    prompt.once('SIGINT', () => prompt.close());
    prompt.once('close', () => resolve(''));
    void prompt
      .question(`Type ${TARGET_DATABASE} to write to it: `)
      .then(resolve, () => resolve(''));
  });
  prompt.close();
  if (answer !== TARGET_DATABASE)
    throw new SafeError('The name did not match. Nothing was written.');
}
