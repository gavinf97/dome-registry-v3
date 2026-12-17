import { Component, input } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';

/** One figure with its icon, as on the Observatory. With a link the whole tile can be pressed. */
@Component({
  selector: 'app-stat-tile',
  imports: [RouterLink, NgTemplateOutlet],
  template: `
    <ng-template #inside>
      <span class="circle" aria-hidden="true"><i class="icon icon-common" [class]="'icon-' + icon()"></i></span>
      <span class="words">
        @if (value() === null) {
          <span class="value waiting" aria-hidden="true"></span>
        } @else {
          <span class="value">{{ value() }}</span>
        }
        <span class="label">{{ label() }}</span>
      </span>
    </ng-template>
    @if (link(); as to) {
      <a class="tile" [class.is-light]="light()" [routerLink]="to" [queryParams]="query()">
        <ng-container [ngTemplateOutlet]="inside" />
      </a>
    } @else {
      <div class="tile" [class.is-light]="light()"><ng-container [ngTemplateOutlet]="inside" /></div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .tile {
      display: flex;
      align-items: center;
      gap: var(--space-4);
      height: 100%;
      padding: var(--space-4) var(--space-5);
      border: 2px solid transparent;
      border-radius: var(--radius-card);
      color: var(--dome-surface);
      text-decoration: none;
    }
    @media (max-width: 575px) {
      .tile {
        padding: var(--space-2) var(--space-3);
      }
    }
    a.tile:hover {
      border-color: var(--dome-orange);
    }
    a.tile:hover .label {
      text-decoration: underline;
      text-decoration-color: var(--dome-orange);
      text-decoration-thickness: 2px;
      text-underline-offset: 4px;
    }
    .circle {
      display: grid;
      flex: none;
      place-items: center;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--dome-surface) 12%, var(--dome-navy));
      font-size: 1.35rem;
      line-height: 1;
    }
    .circle .icon {
      color: var(--icon-on-dark, var(--dome-surface));
    }
    .words {
      min-width: 0;
    }
    .value,
    .label {
      display: block;
    }
    .value {
      font-size: var(--text-2xl);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      line-height: 1.15;
    }
    .waiting {
      width: 4rem;
      height: 1.75rem;
      border-radius: var(--radius-control);
      background: var(--dome-on-navy-line);
    }
    .label {
      color: var(--dome-pale);
      font-size: var(--text-sm);
      line-height: 1.35;
    }
    .is-light {
      border-color: var(--dome-border);
      background: var(--dome-surface);
      color: var(--dome-navy);
    }
    .is-light .circle {
      background: var(--dome-navy);
      color: var(--dome-surface);
    }
    .is-light .label {
      color: var(--dome-muted);
    }
    .is-light .waiting {
      background: var(--dome-border);
    }
  `,
})
export class StatTile {
  readonly icon = input.required<string>();
  /** Null while it loads. */
  readonly value = input.required<string | null>();
  readonly label = input.required<string>();
  readonly link = input<string>();
  readonly query = input<Params>();
  /** White tile on the tinted page. The default is for a navy band. */
  readonly light = input(false);
}
