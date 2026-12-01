import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, FilterQuery } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, Entry } from '../models';
import { Action, Actor, can, EntryFacts } from '../permissions/permissions';

export type EntryHead = Pick<
  Entry,
  | '_id'
  | 'shortid'
  | 'ownerId'
  | 'journalId'
  | 'locked'
  | 'purgedAt'
  | 'publishedRevisionId'
  | 'sentAt'
  | 'workingRevisionId'
  | 'assignedTo'
  | 'withdrawn'
  | 'flag'
  | 'withdrawalRequested'
>;

export const HEAD_FIELDS = {
  shortid: 1,
  ownerId: 1,
  journalId: 1,
  locked: 1,
  purgedAt: 1,
  publishedRevisionId: 1,
  sentAt: 1,
  workingRevisionId: 1,
  assignedTo: 1,
  withdrawn: 1,
  flag: 1,
  withdrawalRequested: 1,
} as const;

export const SHORTID = /^[A-Za-z0-9_-]{1,64}$/;

export const factsOf = (entry: EntryHead): EntryFacts => ({
  ownerId: entry.ownerId ? String(entry.ownerId) : null,
  journalId: entry.journalId,
  locked: entry.locked,
  purged: Boolean(entry.purgedAt),
  removed: Boolean(entry.withdrawn),
  sent: Boolean(entry.sentAt ?? entry.publishedRevisionId),
});

const NO_JOURNAL: EntryFacts = { ownerId: null, journalId: null, locked: false, sent: true };

/** Entries this person reviews. Null means every entry. An empty list means none. */
export function reviewedJournals(actor: Actor): string[] | null {
  if (can(actor, 'entry.note', NO_JOURNAL)) return null;
  return actor.curatorOf.filter((journalId) =>
    can(actor, 'entry.note', { ...NO_JOURNAL, journalId }),
  );
}

/** Joined to every review query with $and, so a filter can only narrow it. */
export function scopeFilter(actor: Actor): FilterQuery<Entry> {
  const journals = reviewedJournals(actor);
  if (journals === null) return {};
  return {
    journalId: { $in: journals },
    $or: [{ sentAt: { $exists: true } }, { publishedRevisionId: { $ne: null } }],
  };
}

const REFUSED: Partial<Record<Action, string>> = {
  'entry.approve': 'You cannot approve this entry.',
  'entry.reject': 'You cannot reject this entry.',
  'entry.correct': 'You cannot correct this entry.',
  'version.restore': 'You cannot restore a version of this entry.',
  'entry.remove': 'You cannot remove or restore this entry. Only an admin can.',
};

/** Says why a reviewer was refused, when the reason is one they can act on. */
export function refusal(actor: Actor, action: Action, entry: EntryHead): string {
  const base = REFUSED[action] ?? 'You cannot do this.';
  const facts = factsOf(entry);
  if (facts.removed && can(actor, action, { ...facts, removed: false }))
    return `${base} It was removed, so an admin must restore it first.`;
  if (facts.locked && can(actor, action, { ...facts, locked: false }))
    return `${base} It is locked, so ask an admin to unlock it.`;
  if (facts.ownerId !== null && can(actor, action, { ...facts, ownerId: null }))
    return `${base} You wrote it, so another reviewer must decide.`;
  return base;
}

@Injectable()
export class ReviewScope {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
  ) {}

  /** An entry this person reviews. Owners get 404 here too, because this area holds private notes. */
  async entry(actor: Actor, shortid: string): Promise<EntryHead> {
    const entry = SHORTID.test(shortid)
      ? await this.entries
          .findOne({ shortid }, HEAD_FIELDS)
          .maxTimeMS(this.config.mongo.maxTimeMs)
          .lean<EntryHead>()
      : null;
    if (!entry || !can(actor, 'entry.note', factsOf(entry)))
      throw new NotFoundException('We could not find this entry.');
    return entry;
  }

  async entryFor(actor: Actor, action: Action, shortid: string): Promise<EntryHead> {
    const entry = await this.entry(actor, shortid);
    if (!can(actor, action, factsOf(entry)))
      throw new ForbiddenException(refusal(actor, action, entry));
    return entry;
  }
}
