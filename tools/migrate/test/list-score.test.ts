import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { BSON, type Document, type MongoClient } from 'mongodb';
import { closeAll, connect, reset, TARGET_DB, TARGET_URI } from '../../clone/test/servers';
import { v1ListScore } from '../list-score';
import { readReview } from '../map-review';
import { messyReviews, review, withSection } from './v1-fixture';

const { Decimal128, Double, Int32, Long } = BSON;

/** The stages of the v1 list endpoint that make its score, from review.service.ts. */
const sum = (suffix: string) => ({
  $reduce: {
    input: {
      $map: {
        input: {
          $filter: {
            input: { $objectToArray: '$fields' },
            as: 'field',
            cond: { $regexMatch: { input: '$$field.k', regex: `.*${suffix}$`, options: 'i' } },
          },
        },
        as: 'field',
        in: '$$field.v',
      },
    },
    initialValue: 0,
    in: { $add: ['$$value', '$$this'] },
  },
});
const V1_PIPELINE: Document[] = [
  {
    $set: {
      fields: {
        $arrayToObject: {
          $reduce: {
            input: {
              $map: {
                input: {
                  $filter: {
                    input: { $objectToArray: '$$ROOT' },
                    as: 'param',
                    cond: {
                      $in: [
                        '$$param.k',
                        ['publication', 'dataset', 'model', 'optimization', 'evaluation'],
                      ],
                    },
                  },
                },
                as: 'section',
                in: {
                  $map: {
                    input: { $objectToArray: '$$section.v' },
                    as: 'field',
                    in: { k: { $concat: ['$$section.k', '/', '$$field.k'] }, v: '$$field.v' },
                  },
                },
              },
            },
            initialValue: [],
            in: { $concatArrays: ['$$this', '$$value'] },
          },
        },
      },
    },
  },
  { $set: { done: sum('done'), skip: sum('skip') } },
  { $set: { score: { $round: [{ $divide: ['$done', { $add: ['$done', '$skip'] }] }, 2] } } },
  { $project: { score: 1 } },
];

describe('v1 list score', () => {
  let client: MongoClient;
  before(async () => {
    client = await connect(TARGET_URI);
    await reset(client, TARGET_DB);
  });
  after(closeAll);

  const cases: [string, Document][] = Object.entries(messyReviews());
  let n = 1000;
  for (let done = 0; done <= 25; done++)
    for (let skip = 0; skip <= 25; skip++) {
      n += 1;
      const base = review(n);
      for (const s of ['publication', 'optimization', 'model', 'evaluation']) {
        delete base[s].done;
        delete base[s].skip;
      }
      base.dataset.done = new Int32(done);
      base.dataset.skip = new Int32(skip);
      cases.push([`${done} done and ${skip} skipped`, base]);
    }
  for (const [name, value] of [
    ['a decimal count', Decimal128.fromString('3')],
    ['a long count', Long.fromNumber(3)],
    ['a double count', new Double(2.5)],
    ['a date count', new Date(5)],
    ['an object count', { a: 1 }],
    ['an array count', [1]],
    ['a boolean count', true],
  ] as const)
    cases.push([name, withSection(++n, 'dataset', { done: value })]);
  cases.push([
    'a key ending in Done',
    withSection(++n, 'model', { wellDone: new Int32(4), Skip: new Int32(1) }),
  ]);
  cases.push(['an array section', review(++n, { model: [] })]);
  cases.push(['a date section', review(++n, { model: new Date() })]);
  cases.push(['an empty section', review(++n, { model: {} })]);
  cases.push(['a list text in a section', review(++n, { publication: 'x' })]);
  cases.push(['an undefined count', withSection(++n, 'dataset', { done: undefined })]);

  it(`agrees with MongoDB 4.2 on ${cases.length} documents`, async () => {
    const coll = client.db(TARGET_DB).collection('list_score');
    await coll.insertMany(
      cases.map(([, doc]) => doc),
      { ignoreUndefined: false },
    );
    let errors = 0;
    for (const [name, doc] of cases) {
      const [raw] = await coll.find({ _id: doc._id }, { raw: true }).toArray();
      const ours = v1ListScore(readReview(raw as unknown as Buffer));
      let theirs: number | null | 'failed';
      try {
        const [row] = await coll
          .aggregate([{ $match: { _id: doc._id } }, ...V1_PIPELINE])
          .toArray();
        const score = row!.score;
        theirs = score === null || score === undefined ? null : Number(score);
      } catch {
        theirs = 'failed';
        errors += 1;
      }
      assert.deepEqual(ours.failed ? 'failed' : ours.score, theirs, name);
    }
    assert.ok(errors > 0);
  });
});
