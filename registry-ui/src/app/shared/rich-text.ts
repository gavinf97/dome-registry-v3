import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { Block, Inline, parseMarkdown } from '../core/dome/markdown';

/** Text with Markdown, rendered element by element. Never as HTML. */
@Component({
  selector: 'app-rich-text',
  imports: [NgTemplateOutlet],
  template: `
    <ng-container [ngTemplateOutlet]="blocksOf" [ngTemplateOutletContext]="{ $implicit: tree() }" />

    <ng-template #blocksOf let-list>
      @for (b of asBlocks(list); track $index) {
        @switch (b.kind) {
          @case ('p') {
            <p><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: b.inline }" /></p>
          }
          @case ('heading') {
            <p class="heading"><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: b.inline }" /></p>
          }
          @case ('list') {
            @if (b.ordered) {
              <ol [attr.start]="b.start === 1 ? null : b.start">
                <ng-container [ngTemplateOutlet]="itemsOf" [ngTemplateOutletContext]="{ $implicit: b.items }" />
              </ol>
            } @else {
              <ul>
                <ng-container [ngTemplateOutlet]="itemsOf" [ngTemplateOutletContext]="{ $implicit: b.items }" />
              </ul>
            }
          }
          @case ('table') {
            <div class="table-wrap" tabindex="0" role="group" aria-label="Table in the answer">
              <table class="table">
                <thead>
                  <tr>
                    @for (cell of b.head; track $index) {
                      <th scope="col"><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: cell }" /></th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (row of b.rows; track $index) {
                    <tr>
                      @for (cell of row; track $index) {
                        <td><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: cell }" /></td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @case ('code') {
            <pre tabindex="0"><code>{{ b.text }}</code></pre>
          }
          @case ('quote') {
            <blockquote><ng-container [ngTemplateOutlet]="blocksOf" [ngTemplateOutletContext]="{ $implicit: b.blocks }" /></blockquote>
          }
          @case ('rule') {
            <hr />
          }
        }
      }
    </ng-template>

    <ng-template #itemsOf let-items>
      @for (item of items; track $index) {
        <li><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: item.inline }" /><ng-container [ngTemplateOutlet]="blocksOf" [ngTemplateOutletContext]="{ $implicit: item.blocks }" /></li>
      }
    </ng-template>

    <ng-template #inlineOf let-list>
      @for (n of asInline(list); track $index) {
        @switch (n.kind) {
          @case ('text') {<ng-container>{{ n.text }}</ng-container>}
          @case ('strong') {<strong><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: n.children }" /></strong>}
          @case ('em') {<em><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: n.children }" /></em>}
          @case ('sup') {<sup><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: n.children }" /></sup>}
          @case ('sub') {<sub><ng-container [ngTemplateOutlet]="inlineOf" [ngTemplateOutletContext]="{ $implicit: n.children }" /></sub>}
          @case ('code') {<code>{{ n.text }}</code>}
          @case ('link') {<a [href]="n.href" rel="noopener nofollow ugc">{{ n.text }}</a>}
          @case ('nothing') {<span class="nothing">{{ n.text }}</span>}
          @case ('br') {<br />}
        }
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      overflow-wrap: anywhere;
    }

    p,
    ul,
    ol,
    pre,
    blockquote,
    .table-wrap {
      margin: 0 0 var(--space-2);
    }

    ul,
    ol {
      padding-left: 1.3em;
    }

    li {
      margin-bottom: var(--space-1);
    }

    li > :is(p, ul, ol) {
      margin: var(--space-1) 0 0;
    }

    li::marker {
      color: var(--dome-orange-dark);
    }

    strong,
    .heading {
      color: var(--dome-navy);
      font-weight: 700;
    }

    .heading {
      margin-top: var(--space-2);
    }

    .nothing {
      color: var(--dome-muted);
      font-style: italic;
    }

    code {
      padding: 1px 4px;
      border-radius: 3px;
      background: var(--dome-page);
    }

    pre {
      padding: var(--space-3);
      overflow-x: auto;
      border-radius: var(--radius-control);
      background: var(--dome-page);
    }

    pre code {
      padding: 0;
    }

    blockquote {
      padding-left: var(--space-3);
      border-left: 3px solid var(--dome-border);
    }

    :host > :last-child {
      margin-bottom: 0;
    }
  `,
})
export class RichText {
  readonly text = input.required<string>();
  protected readonly tree = computed(() => parseMarkdown(this.text()));

  // Template variables carry no type of their own.
  protected asBlocks(list: unknown): Block[] {
    return (list ?? []) as Block[];
  }

  protected asInline(list: unknown): Inline[] {
    return (list ?? []) as Inline[];
  }
}
