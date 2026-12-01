import { Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { EMPTY, Observable, switchMap } from 'rxjs';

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
    }).pipe(switchMap(load));
  }
}
