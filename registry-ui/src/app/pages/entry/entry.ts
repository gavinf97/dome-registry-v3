import { DatePipe, DOCUMENT } from '@angular/common';
import { Component, computed, effect, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { errorBody, errorMessage, errorStatus } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { Answer } from '../../core/api/types';
import { citation } from '../../core/dome/cite';
import { DOME_FIELDS, DOME_SECTIONS, contentValue } from '../../core/dome/fields';
import { isDrafted } from '../../core/dome/labels';
import { DetailsLoader } from '../../core/dome/details';
import { RegistryTitle } from '../../core/title.strategy';
import { AnswerText } from '../../shared/answer-text';
import { CopyButton } from '../../shared/copy-button';
import { Evidence } from '../../shared/evidence';
import { SourceLine } from '../../shared/source-line';
import { DetailList } from '../../shared/detail-list';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { ScoreBar } from '../../shared/score-bar';
import { StateTag } from '../../shared/state-tag';
import { TrailList } from '../../shared/trail-list';

interface GoneBody {
  message: string;
  hiddenReason: string;
  tombstone: { id: string; purgedAt: string };
}

/** One entry, at its latest version or at the version in the address. */
@Component({
  selector: 'app-entry',
  imports: [
    AnswerText,
    CopyButton,
    DatePipe,
    DetailList,
    Evidence,
    LoadError,
    Loading,
    RouterLink,
    ScoreBar,
    SourceLine,
    StateTag,
    TrailList,
  ],
  templateUrl: './entry.html',
  styleUrl: './entry.scss',
})
export class Entry {
  private readonly api = inject(EntriesApi);
  private readonly title = inject(RegistryTitle);
  private readonly document = inject(DOCUMENT);

  private readonly details = inject(DetailsLoader).load();

  readonly id = input.required<string>();
  readonly n = input<string>();

  protected readonly sections = DOME_SECTIONS;

  protected readonly entry = rxResource({
    params: () => ({ id: this.id(), n: this.n() }),
    stream: ({ params }) =>
      params.n ? this.api.version(params.id, params.n) : this.api.get(params.id),
  });
  protected readonly isPublic = computed(
    () => this.entry.hasValue() && this.entry.value().versions.length > 0,
  );
  /** Only a published entry has a public trail. */
  protected readonly trail = rxResource({
    params: () => (this.isPublic() ? this.id() : undefined),
    stream: ({ params }) => this.api.trail(params),
  });

  protected readonly missing = computed(() => errorStatus(this.entry.error()) === 404);
  /** 410: a hidden version, or an entry removed for legal reasons. */
  protected readonly gone = computed(() => {
    const error = this.entry.error();
    if (errorStatus(error) !== 410) return null;
    const body = errorBody<GoneBody>(error);
    const hidden = body.hiddenReason !== undefined;
    return {
      hidden,
      version: this.n(),
      reason: body.hiddenReason ?? '',
      at: body.tombstone?.purgedAt ?? '',
      message: errorMessage(error),
    };
  });

  protected readonly versions = computed(() =>
    this.entry.hasValue() ? [...this.entry.value().versions].sort((a, b) => b.version - a.version) : [],
  );
  protected readonly latest = computed(
    () => this.versions().find((v) => !v.hidden)?.version ?? 0,
  );
  protected readonly isOld = computed(
    () => !!this.n() && this.entry.hasValue() && this.entry.value().version !== this.latest(),
  );
  protected readonly cite = computed(() =>
    this.entry.hasValue() && this.isPublic() ? citation(this.entry.value(), this.document.location.origin) : null,
  );
  protected readonly draftedCount = computed(() =>
    this.entry.hasValue()
      ? DOME_FIELDS.filter((f) => isDrafted(this.entry.value()?.provenance[f.path])).length
      : 0,
  );

  constructor() {
    effect(() => {
      if (this.entry.hasValue()) {
        const entry = this.entry.value();
        this.title.set(this.n() ? `${entry.title}, version ${entry.version}` : entry.title);
      } else if (this.entry.error()) {
        this.title.set(this.gone() ? 'No longer available' : 'Entry not found');
      }
    });
  }

  protected value(path: string): string {
    return this.entry.hasValue() ? contentValue(this.entry.value().content, path) : '';
  }

  protected answer(path: string): Answer | undefined {
    return this.entry.hasValue() ? this.entry.value().provenance[path] : undefined;
  }

  protected sectionDone(key: string): number | null {
    return this.entry.hasValue() ? (this.entry.value().score.sections[key]?.done ?? null) : null;
  }
}
