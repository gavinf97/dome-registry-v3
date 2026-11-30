import { BSON } from 'mongodb';
import { bson } from './servers';

const {
  Binary,
  Code,
  Decimal128,
  Double,
  Int32,
  Long,
  MaxKey,
  MinKey,
  ObjectId,
  BSONRegExp,
  Timestamp,
} = BSON;

/** Builds a document from raw elements, so it can hold what the driver cannot write. */
function rawDocument(...elements: Buffer[]): Uint8Array {
  const body = Buffer.concat([...elements, Buffer.from([0])]);
  const size = Buffer.alloc(4);
  size.writeInt32LE(body.length + 4);
  return Buffer.concat([size, body]);
}
const element = (type: number, name: string, value: Buffer) =>
  Buffer.concat([Buffer.from([type]), Buffer.from(`${name}\0`), value]);
const int32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32LE(n);
  return b;
};
const string = (text: string) => {
  const bytes = Buffer.from(`${text}\0`);
  return Buffer.concat([int32(bytes.length), bytes]);
};

/** Documents that go wrong in a copy that parses and writes them again. */
export function awkwardDocuments(): Uint8Array[] {
  const deep = { a: [{ b: [[new Int32(1), [new Double(1)]], []] }, null, {}] };
  return [
    bson({ _id: new Int32(1), double: new Double(1), int: new Int32(1), long: Long.fromNumber(1) }),
    bson({ _id: new Int32(2), big: Long.MAX_VALUE, zero: new Double(-0), nan: new Double(NaN) }),
    bson({
      _id: new Int32(3),
      d1: Decimal128.fromString('1.0'),
      d2: Decimal128.fromString('1.00'),
    }),
    bson({ _id: new Int32(4), date: new Date(-1), id: new ObjectId('64b000000000000000000001') }),
    bson({ _id: new Int32(5), present: null }),
    bson({ _id: new Int32(6) }),
    bson(new Map(Object.entries({ _id: new Int32(7), z: 1, a: 2, m: 3 }))),
    bson({ _id: new Int32(8), café: 1, café: 2, availability: 'a', avаilability: 'b' }),
    bson({ _id: new Int32(9), deep }),
    bson({
      _id: new Int32(10),
      bin: new Binary(Buffer.from([0, 1, 255]), 0x80),
      old: new Binary(Buffer.from('x'), 5),
    }),
    bson({
      _id: new Int32(11),
      re: new BSONRegExp('^a.*', 'i'),
      code: new Code('x', { y: 1 }),
      min: new MinKey(),
      max: new MaxKey(),
    }),
    bson({
      _id: new Int32(12),
      ts: new Timestamp({ t: 5, i: 1 }),
      nested: { 'dotted.key': 1, $dollar: 1 },
    }),
    bson({ _id: new ObjectId('64b000000000000000000002'), text: '' }),
    bson({ _id: 'string id', text: 'line\nnext\u0000nul' }),
    // Number-like keys out of order. A JavaScript object would sort them.
    rawDocument(
      element(0x10, '_id', int32(13)),
      element(0x10, '10', int32(1)),
      element(0x10, '2', int32(2)),
      element(0x10, '1', int32(3)),
    ),
    // The same key twice. A JavaScript object would keep one.
    rawDocument(
      element(0x10, '_id', int32(14)),
      element(0x02, 'same', string('first')),
      element(0x02, 'same', string('second')),
    ),
    // The old symbol and undefined types, and a key that means something in JavaScript.
    rawDocument(
      element(0x10, '_id', int32(15)),
      element(0x0e, 'symbol', string('old')),
      element(0x06, 'undefined', Buffer.alloc(0)),
      element(0x10, '__proto__', int32(1)),
    ),
  ];
}
