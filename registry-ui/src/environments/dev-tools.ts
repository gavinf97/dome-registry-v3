import { HttpInterceptorFn } from '@angular/common/http';
import { EnvironmentProviders, Provider, Type } from '@angular/core';

/**
 * Nothing here. `ng serve -c mock` swaps this file for dev-tools.mock.ts, which brings the
 * example data. Because the swap happens at build time, no example data can reach production.
 */
export const devInterceptors: HttpInterceptorFn[] = [];
export const devProviders: (Provider | EnvironmentProviders)[] = [];
export const devPanel: Type<unknown> | null = null;
