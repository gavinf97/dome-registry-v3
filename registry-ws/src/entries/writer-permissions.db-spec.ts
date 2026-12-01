import { HttpException } from '@nestjs/common';
import { J1 } from './testing/fakes';
import { ActorName, Harness } from './testing/harness';

/** Who may call each method that the review routes use. Owner routes are tested over HTTP. */
const CALLERS: ActorName[] = [
  'owner',
  'curator',
  'otherCurator',
  'admin',
  'stranger',
  'ownerToken',
  'suspended',
];

describe('EntryWriter permissions', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(() => h.stop());

  type Target = { id: string; rev: number };
  type Call = (actor: Harness['actors'][ActorName], t: Target) => Promise<unknown>;
  const submitted = (): Promise<Target> => h.submitted();
  const published = async (): Promise<Target> => ({ id: await h.published(), rev: 1 });
  const removed = async (): Promise<Target> => {
    const target = await published();
    await h.writer.remove(h.actors.admin, target.id, { reason: 'x' });
    return target;
  };
  const flagged = async (): Promise<Target> => {
    const target = await published();
    await h.writer.flag(h.actors.admin, target.id, { kind: 'concern', reason: 'x' });
    return target;
  };
  const hidden = async (): Promise<Target> => {
    const target = await published();
    await h.writer.hideVersion(h.actors.admin, target.id, { version: 1, reason: 'x' });
    return target;
  };
  const why = { reason: 'Because' };
  const title = { publication: { title: 'Corrected' } };

  const REVIEW = [403, 200, 404, 200, 404, 403, 404];
  const CLOSED = [403, 403, 404, 403, 404, 403, 404];
  const ADMIN = [403, 403, 404, 200, 404, 403, 404];
  // The order of the results is the order of CALLERS.
  const table: [string, () => Promise<Target>, Call, number[]][] = [
    ['publish', submitted, (a, t) => h.writer.publish(a, t.id, { rev: t.rev }), REVIEW],
    [
      'returnToDraft',
      submitted,
      (a, t) => h.writer.returnToDraft(a, t.id, { rev: t.rev, message: 'x' }),
      REVIEW,
    ],
    ['reject', submitted, (a, t) => h.writer.reject(a, t.id, { rev: t.rev, message: 'x' }), REVIEW],
    [
      'correct a submitted copy',
      submitted,
      (a, t) => h.writer.correct(a, t.id, { rev: t.rev, ...title, ...why }),
      REVIEW,
    ],
    [
      'correct a published version',
      published,
      (a, t) => h.writer.correct(a, t.id, { rev: t.rev, ...title, ...why }),
      REVIEW,
    ],
    ['flag', published, (a, t) => h.writer.flag(a, t.id, { kind: 'retracted', ...why }), REVIEW],
    ['unflag', flagged, (a, t) => h.writer.unflag(a, t.id, why), REVIEW],
    ['remove', published, (a, t) => h.writer.remove(a, t.id, why), ADMIN],
    ['restore', removed, (a, t) => h.writer.restore(a, t.id, why), ADMIN],
    ['save a removed entry', removed, (a, t) => h.writer.save(a, t.id, { rev: t.rev }), CLOSED],
    ['open a removed entry', removed, (a, t) => h.writer.openWorking(a, t.id, t), CLOSED],
    [
      'correct a removed entry',
      removed,
      (a, t) => h.writer.correct(a, t.id, { rev: t.rev, ...title, ...why }),
      CLOSED,
    ],
    [
      'restore a version of a removed entry',
      removed,
      (a, t) => h.writer.restoreVersion(a, t.id, { version: 1, ...why }),
      CLOSED,
    ],
    [
      'hideVersion',
      published,
      (a, t) => h.writer.hideVersion(a, t.id, { version: 1, ...why }),
      REVIEW,
    ],
    [
      'unhideVersion',
      hidden,
      (a, t) => h.writer.unhideVersion(a, t.id, { version: 1, ...why }),
      REVIEW,
    ],
    [
      'restoreVersion',
      published,
      (a, t) => h.writer.restoreVersion(a, t.id, { version: 1, ...why }),
      REVIEW,
    ],
    ['lock', published, (a, t) => h.writer.lock(a, t.id, { locked: true, ...why }), ADMIN],
    [
      'transfer',
      published,
      (a, t) => h.writer.transfer(a, t.id, { accountId: h.actors.stranger.accountId, ...why }),
      ADMIN,
    ],
    [
      'setJournal',
      published,
      (a, t) => h.writer.setJournal(a, t.id, { journalId: J1.id, ...why }),
      ADMIN,
    ],
    ['assign', published, (a, t) => h.writer.assign(a, t.id, { accountId: null }), ADMIN],
    [
      'purge',
      published,
      (a, t) => h.writer.purge(a, t.id, { confirm: t.id, ...why }),
      [404, 404, 404, 200, 404, 404, 404],
    ],
    [
      'openWorking',
      published,
      (a, t) => h.writer.openWorking(a, t.id, { rev: t.rev }),
      [200, 403, 404, 200, 404, 200, 404],
    ],
  ];
  const cases = table.flatMap(([name, make, call, codes]) =>
    CALLERS.map((caller, i) => [name, caller, make, call, codes[i]!] as const),
  );

  it.each(cases)('%s as %s', async (_name, caller, make, call, code) => {
    const target = await make();
    const before = await h.entry(target.id);
    const result = await call(h.actors[caller], target).then(
      () => 200,
      (err: unknown) => (err as HttpException).getStatus(),
    );
    expect(result).toBe(code);
    if (code !== 200) expect(await h.entry(target.id)).toEqual(before);
  });
});
