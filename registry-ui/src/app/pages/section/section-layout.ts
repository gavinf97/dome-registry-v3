import { Component, DOCUMENT, ViewEncapsulation, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterOutlet } from '@angular/router';
import { SideNav, SideNavItem } from '../../shared/side-nav';

/** A group of pages with the group's links beside them. The route gives the links. */
@Component({
  selector: 'app-section-layout',
  imports: [RouterOutlet, SideNav],
  template: `
    <div class="section-layout">
      <app-side-nav [items]="links()" [label]="label()" />
      <div class="section-content"><router-outlet /></div>
    </div>
  `,
  styleUrl: './section-layout.scss',
  encapsulation: ViewEncapsulation.None,
})
export class SectionLayout {
  readonly links = input.required<SideNavItem[]>();
  readonly label = input.required<string>();

  constructor() {
    const page = inject(DOCUMENT);
    // A link to a part that is folded opens it. The page is drawn just after the address changes.
    inject(ActivatedRoute).fragment.pipe(takeUntilDestroyed()).subscribe((id) => {
      if (!id) return;
      setTimeout(() => {
        const target = page.getElementById(id);
        const fold = target?.closest('details');
        if (!fold || fold.open) return;
        fold.open = true;
        target?.scrollIntoView();
      }, 300);
    });
  }
}
