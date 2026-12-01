import { Observable, firstValueFrom, of, throwError, toArray } from 'rxjs';
import { IdlePreload } from './preload';

describe('IdlePreload', () => {
  const run = (data: object | undefined, load: () => Observable<unknown>) =>
    firstValueFrom(new IdlePreload().preload({ data } as never, load).pipe(toArray()));

  it('loads only the pages that ask for it', async () => {
    expect(await run({ preload: true }, () => of('code'))).toEqual(['code']);
    expect(await run(undefined, () => of('code'))).toEqual([]);
  });

  it('stays quiet when the code is gone', async () => {
    expect(await run({ preload: true }, () => throwError(() => new Error('404')))).toEqual([]);
  });
});
