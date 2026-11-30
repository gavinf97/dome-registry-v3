import { parseArgs } from 'node:util';
import { confirmByName, confirmOnTerminal } from '../clone/confirm';
import { describeError, SafeError } from '../clone/names';
import { readPrivateFile, readUriFile } from '../clone/uri-file';
import { runRemove } from './remove';
import { EXIT, readExcludeFile, readJournalFile, runMigration } from './run';
import { runVerify } from './verify';

const HELP = `Usage: npm run migrate -- <run|remove|verify> [options]

run      turns the raw copy in dome_observatory_test_registry into entries, revisions and audit events.
         Dry run unless --confirm is given.
remove   takes out imported copies of drafts and of entries on the --exclude list, when nobody has
         worked on them. Dry run unless --confirm is given. The raw copy is not touched.
verify   reads only, and checks the result against the raw copy.

  --uri-file <path>          mode 600 file with the address (or REGISTRY_MIGRATE_URI_FILE)
  --signing-key-file <path>  mode 600 file with the key the API uses on this database
  --journals <path>          JSON object of short id to journal id
  --exclude <path>           JSON array of short ids to leave out. Drafts are always left out
  --limit <n>                import at most n records
  --confirm                  write, after the database name is typed in a terminal
  --approved-database <name> the name, given here after the maintainer said yes in the conversation
  --remote-approved          allow an address on another machine`;

function readArguments() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        'uri-file': { type: 'string' },
        'signing-key-file': { type: 'string' },
        journals: { type: 'string' },
        exclude: { type: 'string' },
        'approved-database': { type: 'string' },
        limit: { type: 'string' },
        confirm: { type: 'boolean', default: false },
        'remote-approved': { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    });
  } catch {
    throw new SafeError('An argument was not understood. Use --help.', EXIT.usage);
  }
}

/** The same reading as registry-ws: trimmed, at least 32 characters. */
function readSigningKey(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const key = readPrivateFile(path, 'signing key').trim();
  if (key.length < 32) throw new SafeError('The signing key is shorter than 32 characters.');
  return key;
}

async function main(): Promise<number> {
  const { values: args, positionals } = readArguments();
  if (args.help) {
    console.log(HELP);
    return EXIT.ok;
  }
  const [command, ...rest] = positionals;
  if (rest.length || !['run', 'remove', 'verify'].includes(command ?? ''))
    throw new SafeError('Say run, remove or verify. Use --help.', EXIT.usage);
  if (args.limit !== undefined && !/^[1-9]\d{0,5}$/.test(args.limit))
    throw new SafeError('--limit must be a whole number above 0.', EXIT.usage);
  const exclude = args.exclude ? readExcludeFile(args.exclude) : new Set<string>();
  const askPerson =
    args['approved-database'] === undefined
      ? confirmOnTerminal
      : confirmByName(args['approved-database']);
  const shared = {
    address: readUriFile(args['uri-file'] ?? process.env.REGISTRY_MIGRATE_URI_FILE, 'database'),
    remoteApproved: args['remote-approved'],
    signingKey: readSigningKey(args['signing-key-file']),
    exclude,
    print: (line: string) => console.log(line),
  };
  if (command === 'verify') return runVerify(shared);
  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => {
      console.log('Stopping after the current record.');
      stop.abort();
    });
  if (command === 'remove')
    return runRemove({ ...shared, confirm: args.confirm, askPerson, signal: stop.signal });
  return runMigration({
    ...shared,
    confirm: args.confirm,
    limit: args.limit === undefined ? undefined : Number(args.limit),
    journals: args.journals ? readJournalFile(args.journals) : new Map(),
    askPerson,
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
