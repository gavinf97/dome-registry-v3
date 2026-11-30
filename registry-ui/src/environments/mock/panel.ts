import { Component, inject } from '@angular/core';
import { AuthStore } from '../../app/core/auth/auth.store';
import { Persona, persona, setPersona } from './persona';

/** Only in the example data build: says so, and lets a viewer change who they are. */
@Component({
  selector: 'app-example-panel',
  template: `
    <aside class="panel" aria-label="Example data">
      <span>Example data. The people, journals and papers are invented.</span>
      <label>
        View as
        <select (change)="change($event)">
          @for (name of names; track name) {
            <option [value]="name" [selected]="name === persona()">{{ name }}</option>
          }
        </select>
      </label>
    </aside>
  `,
  styles: `
    .panel {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--space-1) var(--space-4);
      padding: var(--space-1) var(--space-4);
      background: var(--dome-caution-tint);
      color: var(--dome-ink);
      font-size: 14px;
    }
  `,
})
export class ExamplePanel {
  private readonly auth = inject(AuthStore);
  protected readonly persona = persona;
  protected readonly names: Persona[] = ['visitor', 'author', 'curator', 'admin'];

  protected change(event: Event): void {
    setPersona((event.target as HTMLSelectElement).value as Persona);
    void this.auth.refresh();
  }
}
