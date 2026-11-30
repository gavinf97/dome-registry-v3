import { parseArgs } from 'node:util';
import { confirmOnTerminal } from './confirm';
import { describeError, SafeError } from './names';
import { EXIT, runClone } from './run';
import { readUriFile } from './uri-file';

const HELP = `Copies one Registry database into dome_observatory_test_registry. Dry run unless --confirm is given.

  --source-uri-file <path>   mode 600 file with the source address
                             (or REGISTRY_CLONE_SOURCE_URI_FILE)
  --target-uri-file <path>   mode 600 file with the target address
                             (or REGISTRY_CLONE_TARGET_URI_FILE)
  --source-db <name>         dome, or dome_registry_v3_dev for a rehearsal
  --confirm                  copy, after the target name is typed in a terminal
  --remote-approved          allow an address on another machine
  --batch <n>                documents in a batch, 1 to 1000 (default 200)
  --throttle-ms <n>          pause between batches, 0 to 60000 (default 100)`;

function wholeNumber(text: string, min: number, max: number, flag: string): number {
  const n = /^\d{1,6}$/.test(text) ? Number(text) : NaN;
  if (!(n >= min && n <= max))
    throw new SafeError(`${flag} must be a whole number from ${min} to ${max}.`, EXIT.usage);
  return n;
}

function readArguments() {
  try {
    return parseArgs({
      options: {
        'source-uri-file': { type: 'string' },
        'target-uri-file': { type: 'string' },
        'source-db': { type: 'string' },
        confirm: { type: 'boolean', default: false },
        'remote-approved': { type: 'boolean', default: false },
        batch: { type: 'string', default: '200' },
        'throttle-ms': { type: 'string', default: '100' },
        help: { type: 'boolean', default: false },
      },
    }).values;
  } catch {
    // The parser's own message repeats what was typed, which could be an address.
    throw new SafeError('An argument was not understood. Use --help.', EXIT.usage);
  }
}

async function main(): Promise<number> {
  const args = readArguments();
  if (args.help) {
    console.log(HELP);
    return EXIT.ok;
  }
  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => {
      console.log('Stopping after the current batch.');
      stop.abort();
    });
  return runClone({
    source: readUriFile(
      args['source-uri-file'] ?? process.env.REGISTRY_CLONE_SOURCE_URI_FILE,
      'source',
    ),
    target: readUriFile(
      args['target-uri-file'] ?? process.env.REGISTRY_CLONE_TARGET_URI_FILE,
      'target',
    ),
    sourceDatabase: args['source-db'] ?? '',
    confirm: args.confirm,
    remoteApproved: args['remote-approved'],
    batchSize: wholeNumber(args.batch, 1, 1000, '--batch'),
    throttleMs: wholeNumber(args['throttle-ms'], 0, 60_000, '--throttle-ms'),
    print: (line) => console.log(line),
    askPerson: confirmOnTerminal,
    signal: stop.signal,
  });
}

process.on('unhandledRejection', (err) => {
  console.error(describeError(err));
  process.exit(EXIT.refused);
});

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(describeError(err));
    process.exitCode = err instanceof SafeError ? err.exitCode : EXIT.refused;
  },
);
