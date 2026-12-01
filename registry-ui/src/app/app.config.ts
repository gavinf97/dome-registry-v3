import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import {
  ApplicationConfig,
  LOCALE_ID,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEnGb from '@angular/common/locales/en-GB';
import {
  TitleStrategy,
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withPreloading,
} from '@angular/router';
import { devInterceptors, devProviders } from '../environments/dev-tools';
import { routes } from './app.routes';
import { csrfInterceptor } from './core/api/csrf.interceptor';
import { IdlePreload } from './core/preload';
import { RegistryTitle } from './core/title.strategy';

registerLocaleData(localeEnGb);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withPreloading(IdlePreload),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
    ),
    // The API checks X-CSRF-Token against the session. Angular's cookie scheme is not used.
    provideHttpClient(
      withNoXsrfProtection(),
      withInterceptors([csrfInterceptor, ...devInterceptors]),
    ),
    { provide: TitleStrategy, useExisting: RegistryTitle },
    { provide: LOCALE_ID, useValue: 'en-GB' },
    ...devProviders,
  ],
};
