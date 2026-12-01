import { Component, computed, input } from '@angular/core';
import { EntryDetail } from '../core/api/types';
import { disclosureOf } from '../core/dome/disclosure';
import { plural } from '../core/dome/labels';
import { CopilotMark } from './copilot-mark';

/**
 * Says whether AI helped to write this version and what people did with the drafts. It states only
 * what the record holds. An import from v1 has no record of a check, so none is claimed.
 */
@Component({
  selector: 'app-entry-disclosure',
  imports: [CopilotMark],
  template: `
    @let d = counts();
    <section class="disclosure" [class.is-ai]="kind() === 'ai'" aria-labelledby="h-disclosure">
      @if (kind() === 'ai') {
        <app-copilot-mark class="mark" [size]="44" />
      }
      <div class="words">
        <h2 id="h-disclosure">{{ heading() }}</h2>
        <p>{{ text() }}</p>
        @if (kind() === 'ai' && rows().length) {
          <div class="bar" aria-hidden="true">
            @for (row of rows(); track row.key) {
              <span [class]="row.key" [style.flex-grow]="row.n"></span>
            }
          </div>
          <ul>
            @for (row of rows(); track row.key) {
              <li>
                <span class="swatch" [class]="row.key" aria-hidden="true"></span>
                <span><strong>{{ row.n }}</strong> {{ row.label }}</span>
              </li>
            }
          </ul>
        }
        @if (d.details) {
          <p class="more">AI also drafted {{ plural(d.details, 'optional detail') }}.</p>
        }
        @if (d.tools.length) {
          <p class="more">Drafted with {{ d.tools.join(' and ') }}.</p>
        }
      </div>
    </section>
  `,
  styles: `
    .disclosure {
      display: flex;
      align-items: flex-start;
      gap: var(--space-4);
      margin-bottom: var(--space-5);
      padding: var(--space-3) var(--space-5);
      border: 1px solid var(--dome-border);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
    }

    .disclosure.is-ai {
      padding-block: var(--space-4);
      border-color: var(--dome-navy);
      border-left: 6px solid var(--dome-orange);
      background: var(--dome-pale-tint);
    }

    .mark {
      color: var(--dome-navy);
    }

    @media (max-width: 575px) {
      .mark {
        display: none;
      }
    }

    .words {
      flex: 1;
      min-width: 0;
    }

    h2 {
      margin-bottom: var(--space-1);
      font-size: var(--text-md);
    }

    .is-ai h2 {
      font-size: var(--text-lg);
    }

    p {
      max-width: var(--measure);
      margin: 0;
    }

    .more {
      margin-top: var(--space-2);
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }

    .bar {
      display: flex;
      gap: 2px;
      height: 12px;
      margin: var(--space-3) 0 var(--space-2);
      overflow: hidden;
      border: 1px solid var(--dome-navy);
      border-radius: 6px;
      background: var(--dome-navy);
    }

    .bar span {
      flex: 1 1 0;
    }

    .accepted {
      background: var(--dome-navy);
    }

    .edited {
      background: var(--dome-orange);
    }

    .unchecked {
      background: var(--dome-danger);
    }

    .human {
      background: var(--dome-surface);
    }

    .imported {
      background: var(--dome-pale);
    }

    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-5);
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: var(--text-sm);
    }

    li {
      display: flex;
      align-items: baseline;
      gap: var(--space-2);
    }

    .swatch {
      flex: none;
      width: 12px;
      height: 12px;
      border: 1px solid var(--dome-navy);
      border-radius: 2px;
    }
  `,
})
export class EntryDisclosure {
  readonly entry =
    input.required<Pick<EntryDetail, 'authorship' | 'content' | 'provenance' | 'importedFromV1' | 'isAiGenerated'>>();

  protected readonly plural = plural;
  protected readonly kind = computed(() => this.entry().authorship);
  protected readonly counts = computed(() => disclosureOf(this.entry()));

  /** True when the only sign of AI is the mark that came with the import. */
  private readonly byMark = computed(() => !this.counts().drafted && !this.counts().details);

  /** True when the import kept no record and the journal decided the kind. */
  private readonly inferred = computed(
    () => this.entry().importedFromV1 && this.entry().isAiGenerated === null && this.byMark() && this.counts().imported > 0,
  );

  protected readonly heading = computed(
    () =>
      ({
        ai: 'AI assisted entry',
        human: 'Manually written entry',
      })[this.kind()],
  );

  protected readonly text = computed(() => {
    const d = this.counts();
    const v1 = this.entry().importedFromV1;
    if (this.inferred())
      return this.kind() === 'ai'
        ? 'Registry v1 kept no record of how this entry was written, so it is inferred to be AI assisted.'
        : 'Registry v1 kept no record of how this entry was written, so it is inferred from its journal to be written by people.';
    switch (this.kind()) {
      case 'human':
        return v1 && d.imported
          ? 'Registry v1 marked this entry as written without AI.'
          : 'No answer in this version is recorded as an AI draft.';
      case 'ai':
        if (this.byMark())
          return 'This entry is marked as AI generated, and Registry v1 kept no record of human checks.';
        if (!d.drafted) return 'People wrote the 21 answers, and AI drafted some of the details.';
        return d.unchecked
          ? `AI drafted ${d.drafted} of the 21 answers, and no person has checked ${d.unchecked === d.drafted ? 'any of them' : `${d.unchecked} of them`} yet.`
          : `AI drafted ${d.drafted} of the 21 answers, and a person accepted or edited each of those drafts.`;
    }
  });

  protected readonly rows = computed(() => {
    const d = this.counts();
    if (this.byMark() && !d.human) return [];
    return [
      { key: 'accepted', n: d.accepted, label: 'AI draft, accepted unchanged by a person' },
      { key: 'edited', n: d.edited, label: 'AI draft, edited by a person' },
      { key: 'unchecked', n: d.unchecked, label: 'AI draft, not checked yet' },
      { key: 'human', n: d.human, label: 'written by a person' },
      { key: 'imported', n: d.imported, label: 'from Registry v1, with no record for each answer' },
    ].filter((row) => row.n);
  });
}
