import { Component, input } from '@angular/core';

export interface Person {
  name: string;
  role: string;
  affiliation: string;
  /** File name in assets/people. */
  photo?: string;
  links?: { label: string; href: string }[];
}

@Component({
  selector: 'app-people',
  template: `
    <ul class="people">
      @for (p of people(); track p.name) {
        <li>
          <div class="top">
            @if (p.photo) {
              <img [src]="'assets/people/' + p.photo" [alt]="'Photo of ' + p.name" width="96" height="96" decoding="async" />
            } @else {
              <span class="no-photo" aria-hidden="true"><i class="icon icon-common icon-user"></i></span>
            }
            <div class="words">
              <h3>{{ p.name }}</h3>
              <p>{{ p.role }}</p>
              <p class="muted small">{{ p.affiliation }}</p>
            </div>
          </div>
          @if (p.links?.length) {
            <p class="links">
              @for (link of p.links; track link.href) {
                <a [href]="link.href" [attr.aria-label]="link.label + ', ' + p.name"
                  >@if (link.label === 'ORCID') {<img src="assets/logos/orcid-id.svg" alt="" width="16" height="16" />} @else {<i class="icon icon-common icon-{{ link.label === 'GitHub' ? 'github' : 'globe' }}" aria-hidden="true"></i>}<span>{{ link.label }}</span></a
                >
              }
            </p>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    .people {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr));
      gap: var(--space-5);
      max-width: none;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    li {
      display: flex;
      flex-direction: column;
      margin: 0;
      overflow: hidden;
      border: 1px solid var(--dome-border);
      border-radius: var(--radius-card);
      background: var(--dome-surface);
    }

    .top {
      display: flex;
      flex: 1;
      align-items: center;
      gap: var(--space-4);
      padding: var(--space-4);
    }

    .top img,
    .no-photo {
      flex: none;
      width: 96px;
      height: 96px;
      border: 3px solid var(--dome-orange);
      border-radius: 50%;
      object-fit: cover;
    }

    .no-photo {
      display: grid;
      place-items: center;
      background: var(--dome-pale-tint);
      color: var(--dome-navy);
      font-size: 2.6rem;
      line-height: 1;
    }

    .words {
      min-width: 0;
    }

    h3 {
      margin: 0 0 var(--space-1);
    }

    p {
      margin: 0;
      line-height: 1.4;
    }

    .links {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-5);
      max-width: none;
      padding: var(--space-2) var(--space-4);
      border-top: 3px solid var(--dome-orange);
      background: var(--dome-navy);
      font-size: var(--text-sm);
    }

    .links a {
      --dome-focus: var(--dome-orange);

      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      padding: 3px 0;
      color: var(--dome-surface);
      text-decoration: none;
    }

    .links span {
      text-decoration: underline;
      text-underline-offset: 3px;
    }

    .links a:hover span {
      text-decoration-color: var(--dome-orange);
      text-decoration-thickness: 2px;
    }

    .links .icon {
      color: var(--dome-surface);
    }
  `,
})
export class People {
  readonly people = input.required<Person[]>();
}
