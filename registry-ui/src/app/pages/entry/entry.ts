import { DatePipe, DOCUMENT } from '@angular/common';
import { Component, afterRenderEffect, computed, effect, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { errorBody, errorMessage, errorStatus } from '../../core/api/api-error';
import { EntriesApi } from '../../core/api/entries.api';
import { Answer, Tombstone } from '../../core/api/types';
import { AuthStore } from '../../core/auth/auth.store';
import { citation, removedCitation } from '../../core/dome/cite';
import { DOME_FIELDS, DOME_SECTIONS, contentValue } from '../../core/dome/fields';
import { doiAddress } from '../../core/dome/doi';
import { flagLabel, roleLabel } from '../../core/dome/labels';
import { plainDoi, plainLine } from '../../core/dome/markdown';
import { DetailsLoader } from '../../core/dome/details';
import { RegistryTitle } from '../../core/title.strategy';
import { AnswerText } from '../../shared/answer-text';
import { CopyButton } from '../../shared/copy-button';
import { Evidence } from '../../shared/evidence';
import { SourceLine } from '../../shared/source-line';
import { DetailList } from '../../shared/detail-list';
import { LoadError } from '../../shared/load-error';
import { Loading } from '../../shared/loading';
import { EntryNav, EntryNavExtra, anchorOf } from '../../shared/entry-nav';
import { EntryDisclosure } from '../../shared/entry-disclosure';
import { InfoTip } from '../../shared/info-tip';
import { NoticeBand } from '../../shared/notice-band';
import { StateTag } from '../../shared/state-tag';
import { TrailList } from '../../shared/trail-list';

interface GoneBody {
  message: string;
  hiddenReason: string;
  tombstone: Tombstone;
}

/** One entry, at its latest version or at the version in the address. */
@Component({
  selector: 'app-entry',
  imports: [
    AnswerText,
    CopyButton,
    DatePipe,
    DetailList,
    EntryDisclosure,
    EntryNav,
    Evidence,
    InfoTip,
    LoadError,
    Loading,
    NoticeBand,
    RouterLink,
    SourceLine,
    StateTag,
    TrailList,
  ],
  templateUrl: './entry.html',
  styleUrl: './entry.scss',
})
export class Entry {
  private readonly api = inject(EntriesApi);
  private readonly auth = inject(AuthStore);
  private readonly title = inject(RegistryTitle);
  private readonly document = inject(DOCUMENT);

  private readonly details = inject(DetailsLoader).load();

  readonly id = input.required<string>();
  readonly n = input<string>();

  protected readonly sections = DOME_SECTIONS;
  protected readonly anchor = anchorOf;
  protected readonly plain = plainLine;
  protected readonly doi = plainDoi;
  protected readonly doiAddress = doiAddress;
  protected readonly flagLabel = flagLabel;
  protected readonly role = roleLabel;
  protected readonly allAuthors = signal(false);

  protected readonly entry = rxResource({
    params: () => ({ id: this.id(), n: this.n() }),
    stream: ({ params }) =>
      params.n ? this.api.version(params.id, params.n) : this.api.get(params.id),
  });
  protected readonly isPublic = computed(
    () => this.entry.hasValue() && this.entry.value().versions.length > 0,
  );
  /** A reader who is signed out can only open a published entry, so its trail need not wait for it. */
  private readonly isReader = computed(() => this.auth.loaded() && !this.auth.signedIn());
  /** The card the reader came from, shown until the entry arrives. */
  protected readonly card = computed(() => (this.n() ? undefined : this.api.seen(this.id())));
  /** Only a published entry has a public trail. */
  protected readonly trail = rxResource({
    params: () => (this.isReader() || this.isPublic() ? this.id() : undefined),
    stream: ({ params }) => this.api.trail(params),
  });

  protected readonly missing = computed(() => errorStatus(this.entry.error()) === 404);
  /** 410: a hidden version, or an entry whose answers were removed. */
  protected readonly gone = computed(() => {
    const error = this.entry.error();
    if (errorStatus(error) !== 410) return null;
    const body = errorBody<GoneBody>(error);
    const hidden = body.hiddenReason !== undefined;
    return {
      hidden,
      version: this.n(),
      reason: body.hiddenReason ?? '',
      tombstone: hidden ? undefined : body.tombstone,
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

  /** The notice on the entry, in words and colour. */
  protected readonly notice = computed(() => {
    const flag = this.entry.hasValue() ? this.entry.value().flag : undefined;
    if (!flag) return null;
    const look = { retracted: ['is-danger', 'times-circle'], concern: ['is-caution', 'exclamation-triangle'], other: ['', 'info'] }[flag.kind];
    return { ...flag, tone: look[0], icon: look[1] };
  });
  /** The address of the entry, which never changes. */
  protected readonly address = computed(() => `${this.document.location.origin}/review/${this.id()}`);
  protected readonly removedCite = computed(() => {
    const tombstone = this.gone()?.tombstone;
    return tombstone ? removedCitation(tombstone, this.document.location.origin) : '';
  });

  protected readonly authors = computed(() =>
    this.entry.hasValue() ? plainLine(this.entry.value().publication.authors ?? '') : '',
  );
  /** Enough names to recognise the paper by. Some records list every address too. */
  protected readonly shortAuthors = computed(() => shorten(this.authors(), 260));
  /** Fields whose answer says that the paper gives nothing. */
  protected readonly emptyFields = computed(
    () => new Set(DOME_FIELDS.filter((f) => isNothing(this.value(f.path))).map((f) => f.path)),
  );
  protected readonly doneBySection = computed(() =>
    this.entry.hasValue()
      ? Object.fromEntries(Object.entries(this.entry.value().score.sections).map(([key, s]) => [key, s.done]))
      : null,
  );
  protected readonly extras = computed<EntryNavExtra[]>(() =>
    this.isPublic()
      ? [
          { id: 'history', label: 'History' },
          { id: 'about-entry', label: 'Versions, citation and data' },
        ]
      : [{ id: 'about-entry', label: 'Data' }],
  );

  constructor() {
    // The router looks for a field before the entry has arrived, so a link to one is followed here.
    const fragment = inject(ActivatedRoute).snapshot.fragment;
    let followed = false;
    afterRenderEffect(() => {
      if (followed || !fragment || !this.entry.hasValue()) return;
      const target = this.document.getElementById(fragment);
      if (!target) return;
      followed = true;
      // Long answers are cut just after they are drawn, which moves what is below them.
      setTimeout(() => target.scrollIntoView(), 150);
    });
    effect(() => {
      if (this.entry.hasValue()) {
        const entry = this.entry.value();
        const mark = entry.flag?.kind === 'retracted' ? 'Retracted: ' : '';
        this.title.set(mark + (this.n() ? `${entry.title}, version ${entry.version}` : entry.title));
      } else if (this.entry.error()) {
        const removed = this.gone()?.tombstone?.publication?.title;
        this.title.set(removed ? `Removed: ${plainLine(removed)}` : this.gone() ? 'No longer available' : 'Entry not found');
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

/** Cut at a comma where there is one near the end. */
function shorten(text: string, most: number): string {
  if (text.length <= most) return text;
  const cut = text.slice(0, most);
  const comma = cut.lastIndexOf(',');
  return `${cut.slice(0, comma > most / 2 ? comma : most)} and others`;
}

const isNothing = (text: string): boolean =>
  !text.trim() || /^(?:not enough information is available|not (?:reported|available|given|provided|stated|applicable))[.!]?$/i.test(text.trim());
