import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { HeroArt } from './hero-art';
import { CopilotMark } from '../../shared/copilot-mark';
import { EntryList } from '../../shared/entry-list';
import { FlowStep, FlowStrip } from '../../shared/flow-strip';
import { InfoTip } from '../../shared/info-tip';
import { DOME_SECTIONS } from '../../core/dome/fields';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';

@Component({
  selector: 'app-home',
  imports: [CopilotMark, DatePipe, DecimalPipe, EntryList, FlowStrip, HeroArt, InfoTip, LoadError, Loading, RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);

  protected readonly parts = DOME_SECTIONS;
  protected readonly latest = rxResource({
    stream: () => this.api.list({ sort: 'newest', limit: 5 }),
  });
  protected readonly stats = rxResource({ stream: () => this.api.stats() });

  /** Mean number of fields reported, from the score counts the API gives. */
  protected readonly meanReported = computed(() => {
    if (!this.stats.hasValue()) return null;
    const rows = this.stats.value().byScore;
    const entries = rows.reduce((n, row) => n + row.count, 0);
    return entries ? rows.reduce((n, row) => n + row.score * row.count, 0) / entries : null;
  });

  protected readonly steps: FlowStep[] = [
    { title: 'Paper', mark: 'paper', text: 'Give the DOI of a published method, or its PDF.' },
    { title: 'Draft', mark: 'copilot', text: 'DOME Copilot drafts the 21 answers for you to check. You can also answer by hand.' },
    { title: 'Review', mark: 'review', text: 'A curator for the journal, or a DOME admin, reads the entry.' },
    { title: 'Publish', mark: 'publish', text: 'The entry goes online with its own address. Later versions keep the history.' },
  ];

  protected search(event: Event, q: string): void {
    event.preventDefault();
    void this.router.navigate(['/browse'], { queryParams: q.trim() ? { q: q.trim() } : {} });
  }
}
