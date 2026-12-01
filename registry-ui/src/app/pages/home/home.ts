import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { StatTile } from '../../shared/stat-tile';
import { HeroArt } from './hero-art';
import { ReportDrawing } from './report-drawing';

const n = (value: number) => value.toLocaleString('en-GB');

@Component({
  selector: 'app-home',
  imports: [HeroArt, ReportDrawing, RouterLink, StatTile],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);

  protected readonly stats = rxResource({ stream: () => this.api.stats() });
  private readonly best = rxResource({ stream: () => this.api.list({ sort: 'score_high', limit: 5 }) });

  protected readonly tiles = computed(() => {
    const s = this.stats.hasValue() ? this.stats.value() : null;
    return [
      { icon: 'documentation', value: s && n(s.entries), label: 'published entries', link: '/browse' },
      { icon: 'book', value: s && n(s.journals), label: 'journals', link: '/journals' },
      { icon: 'chart-line', value: s && s.meanScore.toFixed(1), label: 'of 21 fields reported on average', link: '/trends' },
    ];
  });

  /** A well reported entry without a notice. The list opens while there is none. */
  protected readonly example = computed(() => {
    const entry = this.best.hasValue() ? this.best.value().items.find((e) => !e.flag) : undefined;
    return entry ? ['/review', entry.id] : ['/browse'];
  });

  protected readonly points = [
    { icon: 'list', title: 'What it holds', text: 'Answers to 21 questions about the data, the optimisation, the model and the evaluation.' },
    { icon: 'check-circle', title: 'Who checks it', text: 'A curator from the journal or a DOME admin reviews it before release.' },
    { icon: 'link', title: 'Where it lives', text: 'On a public page of its own with a lasting address and a link to the paper.' },
  ];

  protected search(event: Event, q: string): void {
    event.preventDefault();
    void this.router.navigate(['/browse'], { queryParams: q.trim() ? { q: q.trim() } : {} });
  }
}
