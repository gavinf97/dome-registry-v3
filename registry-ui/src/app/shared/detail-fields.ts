import { Component, ElementRef, booleanAttribute, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Answer } from '../core/api/types';
import { COMMON_LICENCES, DetailSlot, LineProblem, YES_NO, asText, slotsOf } from '../core/dome/details';
import { plural } from '../core/dome/labels';
import { val } from '../core/dom';
import { FieldStatus } from '../core/editor/editor-state';
import { Evidence } from './evidence';
import { SourceLine } from './source-line';

/** The optional details under one answer. Closed, and one line high, until somebody uses them. */
@Component({
  selector: 'app-detail-fields',
  imports: [Evidence, SourceLine],
  templateUrl: './detail-fields.html',
  styleUrl: './detail-fields.scss',
})
export class DetailFields {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly path = input.required<string>();
  /** What the details belong to, for screen readers. */
  readonly of = input.required<string>();
  /** The value as typed. */
  readonly value = input.required<(id: string) => string>();
  readonly problems = input.required<(id: string) => LineProblem[]>();
  readonly answer = input<(id: string) => Answer | undefined>(() => undefined);
  readonly status = input<(id: string) => FieldStatus>();
  readonly locked = input(false);
  /** Opens it at once, where somebody asked for it. */
  readonly startOpen = input(false, { transform: booleanAttribute });

  readonly edited = output<{ id: string; value: string }>();
  readonly left = output<void>();
  readonly accepted = output<string>();
  readonly cleared = output<string>();
  readonly undone = output<string>();

  protected readonly yesNo = YES_NO;
  protected readonly licences = COMMON_LICENCES;
  protected readonly val = val;
  protected readonly plural = plural;

  protected readonly slots = computed(() => slotsOf(this.path()));
  protected readonly filled = computed(() => this.slots().filter((s) => this.value()(s.id).trim()).length);
  protected readonly toCheck = computed(
    () => this.slots().filter((s) => this.status()?.(s.id).accepted === false).length,
  );
  protected readonly wrong = computed(() => this.slots().filter((s) => this.problems()(s.id).length).length);
  protected readonly summary = computed(() => {
    if (!this.filled()) return 'Add details (optional)';
    const parts = [`${this.filled()} of ${this.slots().length} filled`];
    if (this.toCheck()) parts.push(`${this.toCheck()} to check`);
    if (this.wrong()) parts.push(`${plural(this.wrong(), 'correction')} needed`);
    return `Details, ${parts.join(', ')}`;
  });

  /** Opens when something is filled. After that it stays as the person leaves it. */
  protected readonly open = signal(false);

  constructor() {
    effect(() => {
      if (this.filled() || this.startOpen()) untracked(() => this.open.set(true));
    });
  }

  protected toggled(event: Event): void {
    this.open.set((event.target as HTMLDetailsElement).open);
  }

  protected isList(slot: DetailSlot): boolean {
    return slot.type.endsWith('_list');
  }

  protected rows(slot: DetailSlot): number {
    const lines = this.value()(slot.id).split('\n').length;
    return Math.min(8, Math.max(this.isList(slot) ? 2 : 1, lines + (this.isList(slot) ? 1 : 0)));
  }

  protected hasLicence(slot: DetailSlot, licence: string): boolean {
    return asText(this.value()(slot.id)).split('\n').some((line) => line.trim().toLowerCase() === licence.toLowerCase());
  }

  protected addLicence(slot: DetailSlot, licence: string): void {
    const text = this.value()(slot.id).trimEnd();
    this.edited.emit({ id: slot.id, value: text ? `${text}\n${licence}` : licence });
  }

  protected describedBy(slot: DetailSlot): string | null {
    const ids = [slot.help ? `help-${slot.id}` : '', this.problems()(slot.id).length ? `problem-${slot.id}` : ''];
    return ids.filter(Boolean).join(' ') || null;
  }

  protected clear(slot: DetailSlot): void {
    this.cleared.emit(slot.id);
    this.host.nativeElement.ownerDocument.getElementById(`field-${slot.id}`)?.focus();
  }
}
