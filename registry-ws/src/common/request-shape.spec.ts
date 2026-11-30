import type { Request, Response } from 'express';
import { refuseOddShapes, tooDeep } from './request-shape';

const nested = (depth: number): unknown => {
  let value: unknown = 1;
  for (let i = 0; i < depth; i++) value = i % 2 ? [value] : { value };
  return value;
};

describe('request shape', () => {
  it('takes the bodies the API uses', () => {
    for (const body of [undefined, null, 'text', 5, {}, { a: [{ b: ['c'] }] }, nested(20)])
      expect(tooDeep(body)).toBe(false);
  });

  it('refuses deep bodies without using the stack', () => {
    expect(tooDeep(nested(21))).toBe(true);
    expect(tooDeep(nested(200_000))).toBe(true);
  });

  it('refuses a null character in the address', () => {
    const run = (originalUrl: string, body?: unknown) => {
      const next = jest.fn();
      const json = jest.fn();
      const status = jest.fn(() => ({ json }));
      refuseOddShapes({ originalUrl, body } as Request, { status } as unknown as Response, next);
      return next.mock.calls.length === 1 ? 200 : status.mock.calls.flat()[0];
    };
    expect(run('/api/entries?q=100%25')).toBe(200);
    expect(run('/api/entries?q=%00')).toBe(400);
    expect(run('/api/entries', nested(50))).toBe(400);
  });
});
