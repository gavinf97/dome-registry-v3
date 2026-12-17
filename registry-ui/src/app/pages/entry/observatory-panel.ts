import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { EntriesApi } from '../../core/api/entries.api';

const CLASSES = {
  positive: 'AI/ML methods paper',
  negative: 'Other paper',
  undetermined: 'Undetermined',
};

/** The classification and domain of the paper from DOME Observatory. Absent when it does not know the paper. */
@Component({
  selector: 'app-observatory-panel',
  template: `
    @if (found.isLoading() || paper()) {
      <section class="observatory" aria-labelledby="h-observatory" [attr.aria-busy]="paper() ? null : true">
        <div class="top">
          <img src="assets/brand/observatory-mark-light.svg" alt="" width="44" height="44" />
          <h2 id="h-observatory">In DOME Observatory</h2>
          @if (paper(); as p) {
            <a class="button button-small" [href]="p.url">See this paper<span class="visually-hidden"> in DOME Observatory</span></a>
          }
        </div>
        @if (paper()) {
          <dl>
            @for (fact of facts(); track fact.label) {
              <div>
                <dt>{{ fact.label }}</dt>
                <dd>
                  <ul>
                    @for (value of fact.values; track value) {
                      <li>{{ value }}</li>
                    }
                  </ul>
                </dd>
              </div>
            }
          </dl>
          <p class="muted small">DOME Observatory assigns these terms with a language model.</p>
        } @else {
          <p class="muted wait">Looking up the paper</p>
        }
      </section>
    }
  `,
  styles: `
    .observatory {
      margin-bottom: var(--space-6);
      padding: var(--space-4) var(--space-5);
      border: 1px solid var(--dome-border);
      border-top: 3px solid var(--dome-orange);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
    }
    .top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
      margin-bottom: var(--space-4);
    }
    h2 {
      flex: 1 1 12rem;
      margin: 0;
      font-size: var(--text-lg);
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
      gap: var(--space-4) var(--space-5);
      margin: 0 0 var(--space-4);
    }
    dt {
      margin-bottom: var(--space-1);
      color: var(--dome-muted);
      font-size: var(--text-sm);
      font-weight: 400;
    }
    dd {
      margin: 0;
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      margin: 0;
      padding: 2px var(--space-3);
      border: 1px solid var(--dome-border);
      border-radius: 999px;
      background: var(--dome-pale-tint);
      color: var(--dome-navy);
      font-size: var(--text-sm);
    }
    p {
      margin: 0;
    }
    .wait {
      min-height: 9rem;
    }
  `,
})
export class ObservatoryPanel {
  private readonly api = inject(EntriesApi);
  readonly id = input.required<string>();

  protected readonly found = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.observatory(params),
  });
  protected readonly paper = computed(() => (this.found.hasValue() ? this.found.value().paper : null));
  protected readonly facts = computed(() => {
    const p = this.paper();
    if (!p) return [];
    return [
      { label: 'Classification', values: [CLASSES[p.classification]] },
      { label: 'Domain', values: p.domain ? [p.domain] : [] },
      { label: 'Field', values: p.fields },
      { label: 'Topic', values: p.topics },
      { label: 'Learning', values: p.learning },
      { label: 'Model family', values: p.modelFamilies },
      { label: 'Model type', values: p.modelTypes },
      { label: 'Use of the model', values: p.modelUse },
    ].filter((fact) => fact.values.length);
  });
}
