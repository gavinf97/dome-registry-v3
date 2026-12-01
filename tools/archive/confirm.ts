import { createInterface } from 'node:readline/promises';
import { SafeError } from './names';

export type AskPerson = (expected: string) => Promise<void>;

/** A pipe or an agent shell has no person to ask and is refused. */
export function assertTerminal(): void {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CLAUDECODE)
    throw new SafeError(
      'Only a person can publish, from their own terminal. Nothing was published.',
    );
}

/** Asks a person to type the number of the draft. No argument or setting takes the place of the answer. */
export const confirmOnTerminal: AskPerson = async (expected) => {
  assertTerminal();
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string>((resolve) => {
    prompt.once('SIGINT', () => prompt.close());
    prompt.once('close', () => resolve(''));
    void prompt
      .question(`A published version cannot be taken back. Type ${expected} to publish it: `)
      .then(resolve, () => resolve(''));
  });
  prompt.close();
  if (answer.trim() !== expected)
    throw new SafeError('The number did not match. Nothing was published.');
};
