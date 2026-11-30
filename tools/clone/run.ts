import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { takeLock } from './lock';
import { assertSourceDatabase, describeError, SafeError, TARGET_DATABASE } from './names';
import { Fingerprint, fingerprint, makePlan, planDigest, type Plan } from './plan';
import { writeReport } from './report';
import { openSource, type SourceReader } from './source';
import { openTarget, type TargetWriter } from './target';
import { assertApproved, type ServerAddress } from './uri-file';

export const EXIT = {
  ok: 0,
  refused: 1,
  usage: 2,
  indexesMissing: 3,
  sourceChanged: 4,
  targetDiffers: 5,
  interrupted: 130,
} as const;

const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const PAUSE_EVERY_READ = 1000;

export interface CloneOptions {
  source: ServerAddress;
  target: ServerAddress;
  sourceDatabase: string;
  confirm: boolean;
  remoteApproved: boolean;
  batchSize: number;
  throttleMs: number;
  print: (line: string) => void;
  askPerson: () => Promise<void>;
  signal?: AbortSignal;
  reportDirectory?: string;
  lockDirectory?: string;
  /** Tests use this to act between batches. */
  afterBatch?: (collection: string) => Promise<void>;
}

interface CollectionReport {
  name: string;
  documents: number;
  bytes: number;
  digest: { before: string; copied?: string; target?: string; after?: string };
}

interface CloneReport {
  runId: string;
  mode: 'dry run' | 'copy';
  source: string;
  target: string;
  serverVersions: { source?: string; target?: string };
  startedAt: string;
  finishedAt?: string;
  stage: string;
  result: string;
  collections: CollectionReport[];
  skipped: string[];
  refused: string[];
  indexes: { collection: string; name: string; state: string }[];
  problems: string[];
}

export async function runClone(options: CloneOptions): Promise<number> {
  const sourceDatabase = assertSourceDatabase(options.sourceDatabase);
  assertApproved(
    [options.source, options.target],
    options.remoteApproved,
    sourceDatabase === 'dome',
  );
  const report: CloneReport = {
    runId: randomUUID(),
    mode: options.confirm ? 'copy' : 'dry run',
    source: sourceDatabase,
    target: TARGET_DATABASE,
    serverVersions: {},
    startedAt: new Date().toISOString(),
    stage: 'checking',
    result: 'not finished',
    collections: [],
    skipped: [],
    refused: [],
    indexes: [],
    problems: [],
  };
  const release = takeLock('clone', options.lockDirectory);
  let source: SourceReader | undefined;
  let code: number = EXIT.refused;
  let wroteTarget = false;
  try {
    source = await openSource(options.source, sourceDatabase);
    const { plan, before } = await survey(options, source, report);
    if (!options.confirm) {
      code = EXIT.ok;
      report.result = 'dry run finished, nothing written';
    } else {
      await options.askPerson();
      stopIfAsked(options);
      const target = await openTarget(options.target, 'write');
      try {
        code = await copy(options, source, target, plan, before, report, () => {
          wroteTarget = true;
        });
      } finally {
        await target.close();
      }
    }
  } catch (err) {
    report.result = 'stopped';
    report.problems.push(describeError(err));
    code = err instanceof SafeError ? err.exitCode : EXIT.refused;
  } finally {
    await source?.close().catch(() => undefined);
    report.finishedAt = new Date().toISOString();
    release();
  }
  for (const problem of report.problems) options.print(`Problem: ${problem}`);
  if (code !== EXIT.ok && wroteTarget)
    options.print(
      `${TARGET_DATABASE} now holds data from this run. Nothing was removed and the run cannot be resumed. Show the report to the maintainer before doing anything else.`,
    );
  options.print(`Result: ${report.result}. Exit code ${code}.`);
  options.print(`Report: ${writeReport('clone', report, options.reportDirectory)}`);
  return code;
}

/** Reads everything once and checks that the copy could go ahead. Writes nothing. */
async function survey(
  options: CloneOptions,
  source: SourceReader,
  report: CloneReport,
): Promise<{ plan: Plan; before: Map<string, Fingerprint> }> {
  const { print } = options;
  const reader = await openTarget(options.target, 'read');
  try {
    report.serverVersions = { source: await source.buildInfo(), target: await reader.buildInfo() };
    print(`Source ${report.source} on MongoDB ${report.serverVersions.source}`);
    print(`Target ${report.target} on MongoDB ${report.serverVersions.target}`);
    if ((await reader.listCollections()).length)
      throw new SafeError(
        `${TARGET_DATABASE} is not empty. The copy only goes into an empty database.`,
      );
  } finally {
    await reader.close();
  }
  const plan = await makePlan(source);
  report.skipped = plan.skipped;
  report.refused = plan.refused;
  for (const line of plan.skipped) print(`Left out: ${line}`);
  for (const line of plan.refused) print(`Refused: ${line}`);
  if (!plan.collections.length && !plan.refused.length)
    throw new SafeError('The source has no collections. Check the database name.');
  const before = new Map<string, Fingerprint>();
  for (const { name, indexes } of plan.collections) {
    print(`${name}: about ${await source.count(name)} documents`);
    const seen = await fingerprint(paced(options, source.find(name, options.batchSize)));
    before.set(name, seen);
    report.collections.push({
      name,
      documents: seen.docs,
      bytes: seen.bytes,
      digest: { before: seen.digest },
    });
    print(`  ${seen.docs} read, ${seen.bytes} bytes, digest ${seen.digest.slice(0, 16)}`);
    for (const index of indexes) {
      report.indexes.push({
        collection: name,
        name: index.name,
        state: index.problem ? `not reproducible, ${index.problem}` : 'can be made again',
      });
      print(
        `  index ${index.name} { ${index.keys.join(', ')} } ${index.options.join(' ')}${index.problem ? ` NOT REPRODUCIBLE: ${index.problem}` : ''}`,
      );
    }
  }
  if (plan.refused.length)
    throw new SafeError('The source holds something this tool does not copy. See "Refused" above.');
  return { plan, before };
}

async function copy(
  options: CloneOptions,
  source: SourceReader,
  target: TargetWriter,
  plan: Plan,
  before: Map<string, Fingerprint>,
  report: CloneReport,
  onWrite: () => void,
): Promise<number> {
  const entry = (name: string) => report.collections.find((c) => c.name === name)!;
  report.stage = 'creating collections';
  if ((await target.listCollections()).length)
    throw new SafeError(`${TARGET_DATABASE} is no longer empty. Nothing was written.`);
  onWrite();
  // create fails if the collection exists, so two runs from two machines cannot both pass here.
  for (const { name, options: settings } of plan.collections)
    await target.createCollection(name, settings);

  report.stage = 'copying';
  for (const { name } of plan.collections) {
    const copied = new Fingerprint();
    let batch: Buffer[] = [];
    let size = 0;
    const flush = async () => {
      if (!batch.length) return;
      await target.insertRaw(name, batch);
      batch = [];
      size = 0;
      await options.afterBatch?.(name);
      stopIfAsked(options);
      await sleep(options.throttleMs);
    };
    for await (const bytes of source.find(name, options.batchSize)) {
      // The count matters too: the same document twice would be a fault in the read.
      const hash = copied.add(bytes);
      if ((copied.seen.get(hash) ?? 0) > (before.get(name)!.seen.get(hash) ?? 0))
        throw new SafeError(
          `The source changed during the run, in ${name}. The copy stopped.`,
          EXIT.sourceChanged,
        );
      if (size + bytes.length > MAX_BATCH_BYTES) await flush();
      batch.push(bytes);
      size += bytes.length;
      if (batch.length >= options.batchSize) await flush();
    }
    await flush();
    entry(name).digest.copied = copied.digest;
    options.print(`${name}: ${copied.docs} documents copied`);
  }

  report.stage = 'creating indexes';
  for (const { name, indexes } of plan.collections) {
    for (const index of indexes) {
      const line = report.indexes.find((i) => i.collection === name && i.name === index.name)!;
      if (index.problem) continue;
      try {
        await target.createIndexes(name, [index.spec]);
        line.state = 'created';
      } catch (err) {
        line.state = `not created. ${describeError(err)}`;
        report.problems.push(`Index ${index.name} on ${name} was not created.`);
      }
    }
  }

  report.stage = 'reading the source again';
  let changed = false;
  if (planDigest(await makePlan(source)) !== planDigest(plan)) {
    changed = true;
    report.problems.push('Collections, options or indexes of the source changed during the run.');
  }
  for (const { name } of plan.collections) {
    const first = before.get(name)!;
    const after = await fingerprint(paced(options, source.find(name, options.batchSize)));
    entry(name).digest.after = after.digest;
    if (after.digest !== first.digest || entry(name).digest.copied !== first.digest) {
      changed = true;
      report.problems.push(
        `${name} changed in the source during the run: ${first.missingFrom(after)} removed or changed, ${after.missingFrom(first)} new or changed.`,
      );
    }
  }

  report.stage = 'reading the target';
  let differs = false;
  const copyPlan = await makePlan(target);
  for (const { name } of plan.collections) {
    const first = before.get(name)!;
    const seen = await fingerprint(target.find(name, options.batchSize));
    entry(name).digest.target = seen.digest;
    if (seen.digest !== entry(name).digest.copied) {
      differs = true;
      report.problems.push(
        `${name} differs in the target: ${first.missingFrom(seen)} missing or different, ${seen.missingFrom(first)} unexpected.`,
      );
    }
  }
  const missingIndexes = report.indexes.some((index) => index.state !== 'created');
  const created = (collection: string, name: string) =>
    report.indexes.some(
      (i) => i.collection === collection && i.name === name && i.state === 'created',
    );
  if (planDigest(copyPlan) !== planDigest(plan, created)) {
    differs = true;
    report.problems.push('Collections, options or indexes of the target differ from the source.');
  }

  report.stage = 'finished';
  if (changed) {
    report.result = 'the source changed during the run, so this copy must not be used';
    return EXIT.sourceChanged;
  }
  if (differs) {
    report.result = 'the target differs from the source, so this copy must not be used';
    return EXIT.targetDiffers;
  }
  if (missingIndexes) {
    report.result = 'documents verified, some indexes were not made again';
    return EXIT.indexesMissing;
  }
  report.result = 'verified: source unchanged and target equal';
  return EXIT.ok;
}

function stopIfAsked(options: CloneOptions): void {
  if (options.signal?.aborted) throw new SafeError('The run was interrupted.', EXIT.interrupted);
}

/** Pauses between reads so other services on the server are not slowed. */
async function* paced(options: CloneOptions, documents: AsyncIterable<Buffer>) {
  let n = 0;
  for await (const bytes of documents) {
    yield bytes;
    n += 1;
    if (n % Math.min(options.batchSize, PAUSE_EVERY_READ) === 0) {
      stopIfAsked(options);
      await sleep(options.throttleMs);
    }
  }
}
