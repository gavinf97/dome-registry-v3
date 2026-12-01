import { Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { EMPTY, Observable, catchError, switchMap } from 'rxjs';

/** Loads the code of the most used pages once the browser has nothing else to do. */
@Injectable({ providedIn: 'root' })
export class IdlePreload implements PreloadingStrategy {
  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    if (!route.data?.['preload']) return EMPTY;
    return new Observable<void>((idle) => {
      const go = (): void => {
        idle.next();
        idle.complete();
      };
      if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 3000 });
      else setTimeout(go, 1000);
      // A tab left open over an update asks for code that is gone. The page itself will say so if it is needed.
    }).pipe(switchMap(load), catchError(() => EMPTY));
  }
}
