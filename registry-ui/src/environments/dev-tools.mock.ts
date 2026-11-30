import { HttpInterceptorFn } from '@angular/common/http';
import { EnvironmentProviders, Provider, Type } from '@angular/core';
import { STREAM_FETCH } from '../app/core/api/copilot.api';
import { LEAVE_PAGE } from '../app/core/auth/auth.store';
import { ExamplePanel } from './mock/panel';
import { setPersona } from './mock/persona';
import { mockInterceptor, mockStream } from './mock/server';

/** Takes the place of dev-tools.ts in `ng serve -c mock` and `ng build -c mock`. */
export const devInterceptors: HttpInterceptorFn[] = [mockInterceptor];
export const devProviders: (Provider | EnvironmentProviders)[] = [
  { provide: STREAM_FETCH, useValue: mockStream },
  {
    provide: LEAVE_PAGE,
    useValue: (url: string) => {
      setPersona('author');
      window.location.assign(new URLSearchParams(url.split('?')[1]).get('returnTo') ?? '/');
    },
  },
];
export const devPanel: Type<unknown> | null = ExamplePanel;
