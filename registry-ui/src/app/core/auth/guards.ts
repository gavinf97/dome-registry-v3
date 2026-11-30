import { inject } from '@angular/core';
import { CanActivateFn, CanDeactivateFn, Router } from '@angular/router';
import { AuthStore } from './auth.store';

export const signedInGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  await auth.ready();
  return (
    auth.signedIn() || router.createUrlTree(['/sign-in'], { queryParams: { returnTo: state.url } })
  );
};

export interface HasUnsavedWork {
  /** Returns true when it is safe to leave. May ask the person. */
  canLeave(): boolean | Promise<boolean>;
}

export const unsavedGuard: CanDeactivateFn<HasUnsavedWork> = (component) =>
  component?.canLeave ? component.canLeave() : true;
