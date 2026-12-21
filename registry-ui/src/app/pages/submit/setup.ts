import { Component, DOCUMENT, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { CopilotApi } from '../../core/api/copilot.api';
import { EntriesApi } from '../../core/api/entries.api';
import { BuiltinId, Resolved, WorkingCopy } from '../../core/api/types';
import { Announcer } from '../../core/announcer';
import { checked, val } from '../../core/dom';
import { addressProblem, hostOf, keyProblem, modelProblem, tidyAddress } from '../../core/editor/own-model';
import { CopilotMark } from '../../shared/copilot-mark';
import { InfoTip } from '../../shared/info-tip';
import { DuplicateNotice } from './duplicate-notice';
import { JournalRequestForm } from './journal-request';
import { PdfPicker } from './pdf-picker';
import { OTHER, ProviderOption, ProviderPicker } from './provider-picker';
import { ModelChoice, StartedRun, SubmitSession } from './submit-session';

/** One sentence on what each built-in model is good at and what it gives up. */
const SUMMARY: Readonly<Record<BuiltinId, string>> = {
  deepseek: 'Reads the whole paper in one go and is the most thorough, but the company can change the model or access without notice.',
  ai4eosc: 'Runs on European research hardware with smaller models that use less energy, but reads the paper in passages and can miss details.',
};

/** The part of /about/copilot that explains how each built-in model drafts. */
const MODE_OF: Readonly<Record<BuiltinId, string>> = { deepseek: 'large', ai4eosc: 'short-context' };

/** The name of a model without the folders some services put before it. */
const shortModel = (model: string): string => model.split('/').pop() ?? model;

type Field = 'identifier' | 'pdf' | 'model' | 'provider' | 'address' | 'name' | 'key' | 'consent';

/** In the order of the page, with the part that takes focus. */
const FIELDS: readonly [Field, string][] = [
  ['identifier', 'identifier'],
  ['pdf', 'pdf'],
  ['model', 'choice-model'],
  ['provider', 'own-provider'],
  ['address', 'own-address'],
  ['key', 'own-key'],
  ['name', 'own-model'],
  ['consent', 'consent'],
];

/**
 * The paper, the model and the agreement on one page, and one button that starts the draft. The
 * entry is made only when that button is pressed and nothing is missing. Also shown for a draft
 * that has no answers yet. It is the only place where DOME Copilot can be started.
 */
@Component({
  selector: 'app-setup',
  imports: [CopilotMark, DuplicateNotice, InfoTip, JournalRequestForm, PdfPicker, ProviderPicker, RouterLink],
  templateUrl: './setup.html',
  styleUrl: './setup.scss',
})
export class Setup {
  private readonly api = inject(EntriesApi);
  private readonly copilot = inject(CopilotApi);
  private readonly session = inject(SubmitSession);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly document = inject(DOCUMENT);

  /** A draft that exists already. Without one, the entry is made here. */
  readonly entry = input<WorkingCopy | null>(null);
  /** Says why the files have to be chosen again. */
  readonly lostFiles = input(false);
  readonly started = output<StartedRun>();

  /** Set when the last paper did not work. The model is as it was. */
  protected readonly anotherPaper = this.session.anotherPaper;
  protected readonly val = val;
  protected readonly checked = checked;
  protected readonly host = hostOf;

  protected readonly options = rxResource({ stream: () => this.copilot.options() });

  protected readonly pdfs = signal<readonly File[]>([]);
  protected readonly identifier = signal('');
  protected readonly resolved = signal<Resolved | null>(null);
  private lookedUp = '';
  private finding: Promise<void> = Promise.resolve();
  protected readonly lookupProblem = signal('');
  protected readonly summary = SUMMARY;
  protected readonly modeOf = MODE_OF;
  protected readonly shortModel = shortModel;
  protected readonly choice = signal<'' | BuiltinId | 'own'>('');
  protected readonly address = signal('');
  protected readonly model = signal('');
  protected readonly key = signal('');
  /** The models the provider listed for the key, as in DOME Copilot. Empty until loaded. */
  protected readonly loaded = signal<readonly string[]>([]);
  protected readonly loadedNote = signal('');
  protected readonly loadProblem = signal('');
  protected readonly loading = signal(false);
  protected readonly modelNames = computed(() => {
    const known = this.preset()?.models ?? [];
    return [...known, ...this.loaded().filter((m) => !known.includes(m))];
  });
  /** Drafts one area at a time, for a small model. */
  protected readonly small = signal(false);
  /** The person gives an address of their own. */
  private readonly elsewhere = signal(false);
  protected readonly consent = signal(false);
  protected readonly busy = signal<'' | 'lookup' | 'start' | 'manual'>('');
  protected readonly startProblem = signal('');
  /** True after the button was pressed once. Problems are shown from then on, until they are solved. */
  private readonly asked = signal(false);
  /** Fields the person has left with something in them. */
  private readonly left = signal<ReadonlySet<Field>>(new Set());

  protected readonly fullText = computed(() => !!this.resolved()?.fullText);
  /** No PDF and no open full text yet: the Draft button looks unavailable until there is one. */
  protected readonly noPaper = computed(() => !this.pdfs().length && !this.fullText());
  /** The built-in model that is chosen, if one is. */
  protected readonly builtin = computed(() =>
    this.options.hasValue() ? this.options.value().builtins.find((b) => b.id === this.choice()) : undefined,
  );
  /** Where the focus goes when no model is chosen: the first that can be used. */
  private readonly firstChoice = computed(() => {
    const open = this.options.hasValue() ? this.options.value().builtins.find((b) => b.available) : undefined;
    return open ? `choice-${open.id}` : 'choice-own';
  });
  /** The company whose address is in the field. */
  protected readonly preset = computed(() =>
    this.options.hasValue()
      ? this.options.value().ownModel.presets.find((p) => tidyAddress(p.baseUrl) === tidyAddress(this.address()))
      : undefined,
  );
  protected readonly provider = computed(() => (this.elsewhere() ? OTHER : (this.preset()?.id ?? (this.address() ? OTHER : ''))));
  protected readonly providers = computed<ProviderOption[]>(() => {
    if (!this.options.hasValue()) return [];
    const { presets, customHosts } = this.options.value().ownModel;
    return customHosts ? [...presets, { id: OTHER, label: 'Another provider' }] : presets;
  });
  /** Who the agreement names. */
  protected readonly recipient = computed(() => {
    if (!this.options.hasValue()) return '';
    const builtin = this.builtin();
    if (builtin) return builtin.provider;
    return this.preset()?.label || hostOf(this.address()) || 'the provider you choose';
  });

  private readonly problems = computed<Partial<Record<Field, string>>>(() => {
    const found: Partial<Record<Field, string>> = {};
    if (!this.pdfs().length && !this.fullText()) {
      found.pdf = this.resolved() ? 'Add the PDF, because no open full text was found.' : 'Add the PDF of the paper.';
    }
    if (!this.options.hasValue()) return found;
    if (!this.choice()) found.model = 'Choose a model.';
    if (this.choice() === 'own') {
      if (!this.provider()) found.provider = 'Choose a provider.';
      else found.address = addressProblem(this.address(), this.options.value().ownModel);
      found.name = modelProblem(this.model());
      found.key = keyProblem(this.key());
    }
    if (!this.consent()) found.consent = 'Tick the box to agree.';
    return found;
  });

  constructor() {
    effect(() => {
      const entry = this.entry();
      untracked(() => (entry ? this.prefill(entry) : this.keepModel()));
    });
    effect(() => {
      if (!this.options.hasValue()) return;
      const builtins = this.options.value().builtins;
      // Neither model is chosen for the person, and one that is off is chosen no longer.
      untracked(() => {
        const choice = this.choice();
        if (choice && choice !== 'own' && !builtins.find((b) => b.id === choice)?.available) this.choice.set('');
      });
    });
    inject(DestroyRef).onDestroy(() => this.key.set(''));
  }

  /** The model of the last run. A key is never kept, so it is asked for again. */
  private keepModel(): void {
    const before = this.session.model();
    if (!before) return;
    this.choice.set(before.choice);
    this.address.set(before.baseUrl);
    this.model.set(before.model);
    this.small.set(before.small);
  }

  /** What the person gave before, and what is known about the paper of a draft. */
  private prefill(entry: WorkingCopy): void {
    if (this.session.entryId() === entry.id) {
      this.pdfs.set(this.session.pdfs());
      this.keepModel();
      if (this.session.resolved()) return this.resolved.set(this.session.resolved());
    }
    const { doi, pmid, pmcid } = entry.publication;
    const identifier = doi || pmid || pmcid;
    if (identifier) this.finding = this.lookAgain(identifier);
  }

  private async lookAgain(identifier: string): Promise<void> {
    try {
      this.resolved.set(await firstValueFrom(this.api.resolve(identifier)));
    } catch {
      // Only means that open full text is not offered.
    }
  }

  protected problem(field: Field): string {
    if (field === 'identifier') return this.lookupProblem();
    const filled = { address: this.address(), name: this.model(), key: this.key() }[field as 'address'] ?? '';
    return this.asked() || (filled.trim() && this.left().has(field)) ? (this.problems()[field] ?? '') : '';
  }

  protected leave(field: Field): void {
    this.left.set(new Set(this.left()).add(field));
  }

  /** Agreeing to one recipient does not carry over to another, and neither does a key. */
  protected choose(choice: BuiltinId | 'own'): void {
    this.choice.set(choice);
    this.consent.set(false);
    if (choice !== 'own') this.key.set('');
  }

  protected setAddress(address: string): void {
    if (hostOf(address) !== hostOf(this.address())) {
      this.consent.set(false);
      this.key.set('');
      this.forgetModels();
    }
    this.address.set(address);
  }

  /** A model name belongs to its provider, so it is asked for again. */
  protected pickProvider(id: string): void {
    const preset = this.options.hasValue() ? this.options.value().ownModel.presets.find((p) => p.id === id) : undefined;
    this.elsewhere.set(!preset);
    this.setAddress(preset?.baseUrl ?? '');
    this.model.set('');
  }

  /** Asks the provider for its models with the key, so one can be picked from the list. */
  protected async loadModels(): Promise<void> {
    const address = tidyAddress(this.address());
    const key = this.key().trim();
    this.forgetModels();
    if (!address) {
      this.loadProblem.set('Choose a provider first.');
      return;
    }
    if (!key) {
      this.loadProblem.set('Add your API key first, so the provider can list its models.');
      return;
    }
    this.loading.set(true);
    try {
      const { models } = await firstValueFrom(this.copilot.models(address, key));
      this.loaded.set(models);
      const words = models.length === 1 ? '1 model found' : `${models.length} models found`;
      this.loadedNote.set(models.length ? `${words}. Pick one from the list or type a name.` : 'The provider listed no models, so type the name.');
      this.announcer.say(this.loadedNote());
    } catch (error) {
      this.loadProblem.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  private forgetModels(): void {
    this.loaded.set([]);
    this.loadedNote.set('');
    this.loadProblem.set('');
  }

  /** A paper that was found belongs to the identifier it was found by. */
  protected change(identifier: string): void {
    this.identifier.set(identifier);
    this.resolved.set(null);
    this.lookupProblem.set('');
  }

  protected async lookup(event?: Event): Promise<void> {
    event?.preventDefault();
    const identifier = this.identifier().trim();
    if (!identifier) {
      this.lookupProblem.set('Paste a DOI to look up, or leave the field empty.');
      return;
    }
    this.busy.set('lookup');
    this.lookupProblem.set('');
    this.resolved.set(null);
    try {
      const found = await firstValueFrom(this.api.resolve(identifier));
      this.resolved.set(found);
      this.lookedUp = identifier;
      this.announcer.say(`Found: ${found.publication.title}`);
    } catch (error) {
      this.lookupProblem.set(`${errorMessage(error)} To go on without it, empty the field.`);
    } finally {
      this.busy.set('');
    }
  }

  /** An identifier that was typed and not looked up yet is looked up now. */
  private async identified(): Promise<void> {
    await this.finding;
    if (!this.entry() && this.identifier().trim() && !this.resolved()) await this.lookup();
  }

  private create(): Promise<WorkingCopy> {
    return firstValueFrom(this.api.create(this.resolved() ? { identifier: this.lookedUp } : { publication: {} }));
  }

  protected async draft(): Promise<void> {
    if (this.busy()) return;
    this.startProblem.set('');
    this.asked.set(true);
    await this.identified();
    const first = FIELDS.find(([field]) => this.problem(field));
    const choice = this.choice();
    if (!this.options.hasValue()) this.startProblem.set('The models have not loaded, so try again in a moment or answer by hand.');
    if (first || !choice || !this.options.hasValue()) {
      const id = first?.[1] ?? '';
      this.focus(id === 'choice-model' ? this.firstChoice() : id);
      return;
    }
    const own = choice === 'own';
    const picked: ModelChoice = {
      choice,
      baseUrl: own ? tidyAddress(this.address()) : '',
      model: own ? this.model().trim() : '',
      small: own && this.small(),
      consentVersion: this.builtin()?.consentVersion ?? this.options.value().builtins[0]?.consentVersion ?? '',
    };
    this.busy.set('start');
    try {
      const entryId = this.entry()?.id ?? (await this.create()).id;
      this.session.start(entryId, this.resolved(), this.pdfs());
      const abort = new AbortController();
      const events = this.copilot.run(
        {
          entryId,
          task: 'answers',
          choice,
          ...(own ? { baseUrl: picked.baseUrl, model: picked.model, key: this.key().trim(), mode: picked.small ? ('small' as const) : ('large' as const) } : {}),
          consentVersion: picked.consentVersion,
          pdfs: this.pdfs(),
          useOpenFullText: this.fullText() && !this.pdfs().length,
        },
        abort.signal,
      );
      // The request has the key. The field is emptied now.
      this.key.set('');
      const run: StartedRun = { entryId, events, abort };
      this.session.hand(run, picked);
      // The button stays busy: a second press before the next page opens would make a second entry.
      this.started.emit(run);
    } catch (error) {
      this.startProblem.set(errorMessage(error));
      this.busy.set('');
    }
  }

  protected async byHand(): Promise<void> {
    if (this.busy()) return;
    this.startProblem.set('');
    const entry = this.entry();
    if (entry) {
      await this.router.navigate(['/submit', entry.id]);
      return;
    }
    await this.identified();
    if (this.lookupProblem()) return this.focus('identifier');
    this.busy.set('manual');
    try {
      const { id } = await this.create();
      await this.router.navigate(['/submit', id]);
    } catch (error) {
      this.startProblem.set(errorMessage(error));
    } finally {
      this.busy.set('');
    }
  }

  private focus(id: string): void {
    // The words of the problem are drawn first, so that they are read with the field.
    setTimeout(() => {
      const element = this.document.getElementById(id);
      element?.scrollIntoView({ block: 'center' });
      element?.focus({ preventScroll: true });
    });
  }
}
