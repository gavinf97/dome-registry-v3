import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { NEWS } from '../news/news-items';
import { HeroArt } from './hero-art';

@Component({
  selector: 'app-home',
  imports: [DatePipe, DecimalPipe, HeroArt, RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);

  protected readonly news = NEWS.slice(0, 3);
  protected readonly stats = rxResource({ stream: () => this.api.stats() });

  /** The mean comes from the score counts the API gives. */
  protected readonly figures = computed(() => {
    if (!this.stats.hasValue()) return null;
    const { entries, journals, byScore } = this.stats.value();
    const counted = byScore.reduce((n, row) => n + row.count, 0);
    const reported = byScore.reduce((n, row) => n + row.score * row.count, 0);
    return { entries, journals, mean: counted ? reported / counted : 0 };
  });

  protected search(event: Event, q: string): void {
    event.preventDefault();
    void this.router.navigate(['/browse'], { queryParams: q.trim() ? { q: q.trim() } : {} });
  }
}
