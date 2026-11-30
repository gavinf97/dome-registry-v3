import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';

@Component({
  selector: 'app-download',
  imports: [RouterLink, DatePipe, DecimalPipe],
  templateUrl: './download.html',
})
export class Download {
  private readonly api = inject(EntriesApi);
  protected readonly stats = rxResource({ stream: () => this.api.stats() });
}
