import { Component, ElementRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { fieldByPath } from '../../core/dome/fields';
import { GUIDELINES } from './guidelines-text';

@Component({
  selector: 'app-guidelines',
  imports: [RouterLink],
  templateUrl: './guidelines.html',
  styleUrl: './guidelines.scss',
})
export class Guidelines {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly allOpen = signal(false);
  protected readonly parts = GUIDELINES.map((part) => ({
    ...part,
    items: part.items.map((item) => ({ ...item, field: fieldByPath(item.path) })),
  }));

  protected toggleAll(): void {
    this.allOpen.update((open) => !open);
    for (const fold of this.host.nativeElement.querySelectorAll('details')) fold.open = this.allOpen();
  }
}
