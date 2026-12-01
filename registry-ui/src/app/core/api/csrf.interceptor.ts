import { HttpInterceptorFn } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { finalize } from 'rxjs';
import { AuthStore } from '../auth/auth.store';
import { PublicCache } from './public-cache';

const READ = new Set(['GET', 'HEAD', 'OPTIONS']);

export const csrfInterceptor: HttpInterceptorFn = (request, next) => {
  if (READ.has(request.method) || !request.url.startsWith('/api/')) return next(request);
  // Looked up late because the store itself uses HttpClient.
  const injector = inject(Injector);
  const token = injector.get(AuthStore).csrfToken();
  // A change can alter any public answer, so none from before it is shown again.
  const cache = injector.get(PublicCache);
  cache.clear();
  return next(token ? request.clone({ setHeaders: { 'X-CSRF-Token': token } }) : request).pipe(
    finalize(() => cache.clear()),
  );
};
