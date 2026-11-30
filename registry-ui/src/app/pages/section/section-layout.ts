import { Component, input } from '@angular/core';
import { RouterOutlet } from '@angular/router';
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
})
export class SectionLayout {
  readonly links = input.required<SideNavItem[]>();
  readonly label = input.required<string>();
}
