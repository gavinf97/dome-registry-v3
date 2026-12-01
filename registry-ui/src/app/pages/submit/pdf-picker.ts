import { Component, computed, input, model, signal } from '@angular/core';
import { fileSize, pdfProblem } from './submit-session';

@Component({
  selector: 'app-pdf-picker',
  template: `
    <div class="field">
      <label [for]="inputId()">{{ label() }}</label>
      <p class="field-help" [id]="inputId() + '-help'">
        Choose the paper and add supplements - PDFs only, each up to {{ maxMb() }} MB
      </p>
      <input
        type="file"
        class="input"
        accept="application/pdf,.pdf"
        multiple
        [id]="inputId()"
        [attr.aria-describedby]="inputId() + '-help ' + inputId() + '-problem'"
        [attr.aria-invalid]="shown() ? true : null"
        (change)="add($event)"
      />
      <p class="field-error" role="alert" [id]="inputId() + '-problem'">{{ shown() }}</p>
      @if (files().length) {
        <ol class="files">
          @for (file of files(); track $index; let i = $index) {
            <li>
              <span>{{ file.name }} <span class="muted small">{{ size(file.size) }}, {{ i === 0 ? 'the paper' : 'supplement' }}</span></span>
              <button type="button" class="link-button small" (click)="remove(i)">
                Remove<span class="visually-hidden"> {{ file.name }}</span>
              </button>
            </li>
          }
        </ol>
      }
    </div>
  `,
  styles: `
    .files {
      margin: var(--space-3) 0 0;
      padding: 0;
      list-style: none;
    }
    .files li {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: var(--space-1) var(--space-4);
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--dome-border);
    }
    .field-error:empty {
      display: none;
    }
    input[type='file'] {
      padding: var(--space-2);
    }
  `,
})
export class PdfPicker {
  readonly inputId = input.required<string>();
  readonly label = input('PDF of the paper');
  readonly maxMb = input(20);
  readonly files = model.required<readonly File[]>();
  /** A problem the page has found, such as no file at all. */
  readonly error = input('');
  protected readonly problem = signal('');
  protected readonly shown = computed(() => this.problem() || this.error());
  protected readonly size = fileSize;

  protected add(event: Event): void {
    const element = event.target as HTMLInputElement;
    const next = [...this.files(), ...Array.from(element.files ?? [])];
    // Cleared so that the same file can be chosen again after it is removed.
    element.value = '';
    this.problem.set(pdfProblem(next, this.maxMb()));
    if (!this.problem()) this.files.set(next);
  }

  protected remove(index: number): void {
    this.problem.set('');
    this.files.set(this.files().filter((_, i) => i !== index));
  }
}
