import { signal } from '@angular/core';

export type Persona = 'visitor' | 'author' | 'curator' | 'admin';
const KEY = 'example-persona';
const NAMES: Persona[] = ['visitor', 'author', 'curator', 'admin'];

function start(): Persona {
  const asked = new URLSearchParams(location.search).get('as') as Persona | null;
  if (asked && NAMES.includes(asked)) {
    sessionStorage.setItem(KEY, asked);
    return asked;
  }
  const kept = sessionStorage.getItem(KEY) as Persona | null;
  return kept && NAMES.includes(kept) ? kept : 'visitor';
}

const current = signal<Persona>(start());
export const persona = current.asReadonly();

export function setPersona(name: Persona): void {
  sessionStorage.setItem(KEY, name);
  current.set(name);
}

/** Milliseconds each example request takes. `?fast` makes them instant for tests. */
export function wait(): number {
  if (new URLSearchParams(location.search).has('fast')) sessionStorage.setItem('example-fast', '1');
  return sessionStorage.getItem('example-fast') ? 0 : 180;
}
