import { HttpInterceptorFn } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { AuthStore } from '../auth/auth.store';

const READ = new Set(['GET', 'HEAD', 'OPTIONS']);

export const csrfInterceptor: HttpInterceptorFn = (request, next) => {
  if (READ.has(request.method) || !request.url.startsWith('/api/')) return next(request);
  // Looked up late because the store itself uses HttpClient.
  const token = inject(Injector).get(AuthStore).csrfToken();
  return next(token ? request.clone({ setHeaders: { 'X-CSRF-Token': token } }) : request);
};
