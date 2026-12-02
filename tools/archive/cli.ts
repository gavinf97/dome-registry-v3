import { parseArgs } from 'node:util';
import type { ParseArgsOptionsConfig } from 'node:util';
import { resolve } from 'node:path';
import { assertTerminal, confirmOnTerminal } from './confirm';
import { runDiscard } from './discard';
import { runDraft } from './draft';
import { runExport } from './export';
import { latestExport } from './manifest';
import { describe, EXIT, SafeError } from './names';
import { runPublish } from './publish';
import { refreshSite } from './site';
import { runStatus } from './status';
import { readToken } from './token';
import { LIVE, sandbox } from './zenodo';
import type { Site } from './zenodo';

const HELP = `Usage: npm run archive -- <export|status|draft|discard|publish|refresh-site> [options]

export        reads every public entry of a Registry and writes the files to reports/archive
status        shows the newest version on Zenodo, and what changed since. Needs no token
draft         makes one draft version on Zenodo. Dry run unless --confirm is given
discard       deletes a draft that the draft command made. Dry run unless --confirm is given
publish       publishes a draft, after a person types its number in a terminal
refresh-site  writes registry-ui/public/archive.json from the newest version. Needs no token

export
  --origin <origin>       the Registry (default http://localhost:8180)
  --rate <n>              calls a second, 1 to 9 (default 8)
  --allow-invalid         list entries that do not follow the schema instead of stopping
  --allow-sample          allow the invented entries of a development database

status, draft, discard, publish
  --export <folder>       the export to use (default: the newest)
  --sandbox               use sandbox.zenodo.org, with --sandbox-concept
  --sandbox-concept <n>   the record on the sandbox

draft, discard, publish
  --token-file <path>     mode 600 file with the token (default secrets/zenodo_token)
  --confirm               write to Zenodo
  --force                 draft only: go on although nothing changed, or entries are gone
  --draft <n>             discard and publish: the number of the draft`;

const text = { type: 'string' } as const;
const flag = { type: 'boolean', default: false } as const;
const WHERE = { export: text, sandbox: flag, 'sandbox-concept': text };
const WRITE = { ...WHERE, 'token-file': text, confirm: flag };

function read<T extends ParseArgsOptionsConfig>(args: string[], options: T) {
  try {
    return parseArgs({ args, options, strict: true }).values;
  } catch {
    // The parser's own message repeats what was typed, which could be a token.
    throw new SafeError('An argument was not understood. Use --help.', EXIT.usage);
  }
}

function siteOf(args: { sandbox?: boolean; 'sandbox-concept'?: string }): Site {
  const concept = args['sandbox-concept'];
  if (!args.sandbox) {
    if (concept) throw new SafeError('--sandbox-concept needs --sandbox.', EXIT.usage);
    return LIVE;
  }
  if (!concept || !/^\d{1,12}$/.test(concept))
    throw new SafeError('--sandbox needs the record number, as --sandbox-concept.', EXIT.usage);
  return sandbox(concept);
}

const dirOf = (path: string | undefined) => (path ? resolve(path) : latestExport());

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || args.includes('--help')) {
    console.log(HELP);
    return command ? EXIT.ok : EXIT.usage;
  }
  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => stop.abort());
  const run = { print: (line: string) => console.log(line), signal: stop.signal };

  switch (command) {
    case 'export': {
      const o = read(args, {
        origin: { type: 'string', default: 'http://localhost:8180' },
        rate: { type: 'string', default: '8' },
        'allow-invalid': flag,
        'allow-sample': flag,
      });
      if (!/^[1-9]$/.test(o.rate))
        throw new SafeError('--rate must be a whole number from 1 to 9.', EXIT.usage);
      await runExport({
        ...run,
        origin: o.origin,
        perSecond: Number(o.rate),
        allowInvalid: o['allow-invalid'],
        allowSample: o['allow-sample'],
      });
      return EXIT.ok;
    }
    case 'status': {
      const o = read(args, WHERE);
      await runStatus({ ...run, site: siteOf(o), dir: dirOf(o.export) });
      return EXIT.ok;
    }
    case 'draft': {
      const o = read(args, { ...WRITE, force: flag });
      const site = siteOf(o);
      const token = readToken(site, o['token-file']);
      await runDraft({
        ...run,
        site,
        token,
        dir: dirOf(o.export),
        confirm: o.confirm,
        force: o.force,
      });
      return EXIT.ok;
    }
    case 'discard': {
      const o = read(args, { ...WRITE, draft: text });
      const site = siteOf(o);
      const token = readToken(site, o['token-file']);
      return runDiscard({
        ...run,
        site,
        token,
        dir: dirOf(o.export),
        draft: o.draft ?? '',
        confirm: o.confirm,
      });
    }
    case 'publish': {
      const o = read(args, { ...WRITE, draft: text });
      const site = siteOf(o);
      // Checked first, so that nothing is read or sent when there is no person to answer.
      if (o.confirm) assertTerminal();
      const token = readToken(site, o['token-file']);
      return runPublish({
        ...run,
        site,
        token,
        dir: dirOf(o.export),
        draft: o.draft ?? '',
        confirm: o.confirm,
        askPerson: confirmOnTerminal,
      });
    }
    case 'refresh-site':
      read(args, {});
      await refreshSite({ ...run, site: LIVE });
      return EXIT.ok;
    default:
      throw new SafeError('That is not a command of this tool. Use --help.', EXIT.usage);
  }
}

process.on('unhandledRejection', (err) => {
  console.error(describe(err));
  process.exit(EXIT.refused);
});

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(describe(err));
    process.exitCode = err instanceof SafeError ? err.exitCode : EXIT.refused;
  },
);
