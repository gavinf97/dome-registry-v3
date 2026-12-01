import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { EntriesApi } from '../../core/api/entries.api';
import { checked, val } from '../../core/dom';
import { pathCode, pathLabel } from '../../core/dome/fields';
import { DetailsLoader, withDetailsInPlace } from '../../core/dome/details';
import { plural } from '../../core/dome/labels';
import { DiffText } from '../../shared/diff-text';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { PageBand } from '../../shared/page-band';

@Component({
  selector: 'app-compare',
  imports: [DatePipe, DiffText, LoadError, Loading, PageBand, RouterLink],
  templateUrl: './compare.html',
  styleUrl: './compare.scss',
})
export class Compare {
  private readonly api = inject(EntriesApi);
  private readonly router = inject(Router);

  private readonly details = inject(DetailsLoader).load();

  readonly id = input.required<string>();
  readonly from = input<string>();
  readonly to = input<string>();

  protected readonly all = signal(false);
  protected readonly val = val;
  protected readonly checked = checked;
  protected readonly label = pathLabel;
  protected readonly code = pathCode;
  protected readonly plural = plural;

  protected readonly entry = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.get(params),
  });
  protected readonly versions = computed(() =>
    this.entry.hasValue()
      ? this.entry.value().versions.filter((v) => !v.hidden).sort((a, b) => a.version - b.version)
      : [],
  );
  protected readonly toN = computed(() => Number(this.to()) || (this.versions().at(-1)?.version ?? 0));
  protected readonly fromN = computed(
    () =>
      Number(this.from()) ||
      ([...this.versions()].reverse().find((v) => v.version < this.toN())?.version ?? 0),
  );

  protected readonly comparison = rxResource({
    params: () =>
      this.fromN() && this.toN() && this.fromN() !== this.toN()
        ? { id: this.id(), from: this.fromN(), to: this.toN() }
        : undefined,
    stream: ({ params }) => this.api.compare(params.id, params.from, params.to),
  });
  private readonly rows = computed(() =>
    this.comparison.hasValue() ? withDetailsInPlace(this.comparison.value().fields) : [],
  );
  protected readonly changed = computed(() => this.rows().filter((f) => f.changed));
  protected readonly shown = computed(() =>
    this.all() ? this.rows() : this.changed(),
  );

  protected choose(key: 'from' | 'to', value: string): void {
    void this.router.navigate([], {
      queryParams: { from: this.fromN(), to: this.toN(), [key]: value },
      replaceUrl: true,
    });
  }
}
