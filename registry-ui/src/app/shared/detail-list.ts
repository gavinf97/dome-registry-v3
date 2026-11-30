import { Component, computed, input } from '@angular/core';
import { Answer, Details } from '../core/api/types';
import { asText, detailOf, isWebAddress, slotsOf, yesNoLabel } from '../core/dome/details';
import { CopilotMark } from './copilot-mark';

interface Item {
  text: string;
  href?: string;
}

/** The filled details of one answer. Nothing at all when none is filled. */
@Component({
  selector: 'app-detail-list',
  imports: [CopilotMark],
  template: `
    @if (rows().length) {
      <dl>
        @for (row of rows(); track row.id) {
          <div>
            <dt>{{ row.label }}</dt>
            <dd>
              @for (item of row.items; track $index; let last = $last) {
                @if (item.href) {
                  <a [href]="item.href" rel="nofollow noopener">{{ item.text }}</a>
                } @else {
                  <span>{{ item.text }}</span>
                }{{ last ? '' : row.oneEach ? '' : ', ' }}
                @if (row.oneEach && !last) {
                  <br />
                }
              }
            </dd>
          </div>
        }
      </dl>
      @if (drafted()) {
        <p><app-copilot-mark [size]="22" /> {{ drafted() === rows().length ? 'Details' : 'Some details' }} drafted by DOME Copilot.</p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }

    dl {
      margin: var(--space-2) 0 var(--space-1);
      padding-left: var(--space-4);
      border-left: 3px solid var(--dome-border);
      font-size: var(--text-sm);
    }

    dl > div {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0 var(--space-4);
      margin-bottom: var(--space-1);
    }

    @media (min-width: 576px) {
      dl > div {
        grid-template-columns: 13rem minmax(0, 1fr);
      }
    }

    dt {
      color: var(--dome-muted);
      font-weight: 400;
    }

    dd {
      min-width: 0;
      margin: 0;
      overflow-wrap: anywhere;
      white-space: pre-line;
    }

    p {
      margin: 0 0 var(--space-1);
      color: var(--dome-muted);
      font-size: var(--text-sm);
    }
  `,
})
export class DetailList {
  readonly path = input.required<string>();
  readonly details = input<Details | undefined>();
  readonly provenance = input<Record<string, Answer>>({});

  protected readonly rows = computed(() =>
    slotsOf(this.path()).flatMap((slot) => {
      const value = detailOf(this.details(), slot.id);
      if (value === undefined || value === null || asText(value) === '') return [];
      const items: Item[] = (Array.isArray(value) ? value : [value]).map((item) => {
        const text = String(item);
        if (slot.type === 'yes_no') return { text: yesNoLabel(text) };
        if (slot.type === 'url_list' && isWebAddress(text)) return { text, href: text };
        if (slot.type === 'licence_list') {
          return { text, href: `https://spdx.org/licenses/${encodeURIComponent(text)}.html` };
        }
        return { text };
      });
      return [{ id: slot.id, label: slot.label, items, oneEach: slot.type === 'url_list' }];
    }),
  );
  protected readonly drafted = computed(
    () => this.rows().filter((row) => this.provenance()[row.id]?.source === 'copilot').length,
  );
}
