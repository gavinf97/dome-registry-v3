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
        <li class="card">
          @if (p.photo) {
            <img [src]="'assets/people/' + p.photo" [alt]="'Photo of ' + p.name" width="120" height="120" decoding="async" />
          } @else {
            <span class="no-photo" aria-hidden="true"><i class="icon icon-common icon-user"></i></span>
          }
          <h3>{{ p.name }}</h3>
          <p>{{ p.role }}</p>
          <p class="muted small">{{ p.affiliation }}</p>
          @if (p.links?.length) {
            <p class="links">
              @for (link of p.links; track link.href) {
                <a [href]="link.href" [attr.aria-label]="link.label + ', ' + p.name">{{ link.label }}</a>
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
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 14.5rem), 1fr));
      gap: var(--space-5);
      max-width: none;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    li {
      margin: 0;
      text-align: center;
    }

    img,
    .no-photo {
      width: 120px;
      height: 120px;
      border: 3px solid var(--dome-orange);
      border-radius: 50%;
      object-fit: cover;
    }

    .no-photo {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--dome-surface-alt);
      color: var(--dome-muted);
      font-size: 3rem;
    }

    h3 {
      margin: var(--space-3) 0 var(--space-1);
    }

    p {
      margin: 0;
    }

    .links {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--space-1) var(--space-4);
      margin-top: var(--space-3);
      font-size: var(--text-sm);

      a {
        display: inline-block;
        padding: 3px 0;
      }
    }
  `,
})
export class People {
  readonly people = input.required<Person[]>();
}
