import { writeSync } from 'node:fs';
import type { CommandStartedEvent, MongoClient } from 'mongodb';

/** What one connection may send. Anything else stops the process before it reaches the server. */
export interface CommandPolicy {
  label: string;
  database: string;
  /** Commands allowed on `database`. A list limits the command to those collections. */
  commands: Readonly<Record<string, true | readonly string[]>>;
}

/** Sent by the driver itself. They carry no data. */
const CONNECTION = new Set([
  'hello',
  'ismaster',
  'ping',
  'buildinfo',
  'killcursors',
  'endsessions',
]);

export const READ_COMMANDS = {
  listCollections: true,
  listIndexes: true,
  find: true,
  getMore: true,
  count: true,
  killCursors: true,
} as const;

export const TRIPWIRE_EXIT = 86;

export function violation(
  policy: CommandPolicy,
  event: Pick<CommandStartedEvent, 'commandName' | 'databaseName' | 'command'>,
): string | null {
  const name = event.commandName;
  if (CONNECTION.has(name.toLowerCase()) && ['admin', policy.database].includes(event.databaseName))
    return null;
  const rule = Object.hasOwn(policy.commands, name) ? policy.commands[name] : undefined;
  if (event.databaseName !== policy.database) return `${name} on another database`;
  if (rule === undefined) return name;
  if (rule !== true && !rule.includes(String(event.command[name])))
    return `${name} on a collection outside the list`;
  return null;
}

/**
 * The driver announces a command before it writes to the socket, and listeners run at once. Ending
 * the process here means the command is never sent.
 */
export function armTripwire(client: MongoClient, policy: CommandPolicy): void {
  if (client.listenerCount('commandStarted') || client.options.monitorCommands !== true)
    throw new Error('Tripwire needs its own client with command monitoring on');
  client.on('commandStarted', (event) => {
    const found = violation(policy, event);
    if (!found) return;
    try {
      writeSync(
        2,
        `STOPPED. The ${policy.label} connection tried to send: ${found}. It was not sent.\n`,
      );
    } finally {
      process.exit(TRIPWIRE_EXIT);
    }
  });
}

/** Retries and background work are off, so the list of commands stays short. */
export const CLIENT_OPTIONS = {
  directConnection: true,
  serverSelectionTimeoutMS: 5_000,
  maxPoolSize: 2,
  retryWrites: false,
  retryReads: false,
  monitorCommands: true,
} as const;
