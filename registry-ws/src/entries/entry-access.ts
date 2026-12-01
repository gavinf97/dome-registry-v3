import { ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import type { Entry, Revision } from '../models';
import { Action, Actor, can, EntryFacts } from '../permissions/permissions';
import type { AuditInput } from '../seams';
import { EntryStore } from './entry-store';

export const ENTRY_ACTIONS: readonly Action[] = [
  'entry.readUnpublished',
  'entry.edit',
  'entry.submit',
  'entry.deleteDraft',
  'entry.approve',
  'entry.requestChanges',
  'entry.reject',
  'entry.correct',
  'entry.withdraw',
  'entry.requestWithdrawal',
  'version.hide',
  'version.restore',
  'entry.lock',
  'entry.transfer',
  'entry.setJournal',
  'entry.purge',
  'entry.note',
  'entry.assign',
];

export const factsOf = (entry: Entry): EntryFacts => ({
  ownerId: entry.ownerId ? String(entry.ownerId) : null,
  journalId: entry.journalId,
  locked: entry.locked,
  purged: Boolean(entry.purgedAt),
  sent: Boolean(entry.sentAt ?? entry.publishedRevisionId),
});

export function permissionsOn(actor: Actor | null, entry: Entry): Record<string, boolean> {
  const facts = factsOf(entry);
  return Object.fromEntries(ENTRY_ACTIONS.map((a) => [a, can(actor, a, facts)]));
}

/** The role that gave the actor this right, for the trail. */
export function roleFor(actor: Actor, action: Action, entry: Entry): AuditInput['actorRole'] {
  const facts = factsOf(entry);
  if (can({ ...actor, isAdmin: false, curatorOf: [] }, action, facts)) return 'owner';
  return can({ ...actor, isAdmin: false }, action, facts) ? 'curator' : 'admin';
}

export const gone = (entry: Entry): GoneException =>
  new GoneException({
    statusCode: 410,
    message: 'This entry was permanently removed.',
    tombstone: { id: entry.shortid, purgedAt: entry.purgedAt },
  });

export const notFound = (): NotFoundException =>
  new NotFoundException('There is no entry with this id.');

function existing(entry: Entry | null): Entry {
  if (!entry) throw notFound();
  if (entry.purgedAt) throw gone(entry);
  if (!entry.publishedRevisionId && !entry.workingRevisionId) throw notFound();
  return entry;
}

/** Loads an entry and decides whether the actor may use it. */
@Injectable()
export class EntryAccess {
  constructor(private readonly store: EntryStore) {}

  /** An entry that exists in some form. 404 when it was discarded before publication. */
  async load(shortid: string): Promise<Entry> {
    return existing(await this.store.findEntry(shortid));
  }

  /** The same, with the revision that the entry shows, in one read. */
  async loadShown(shortid: string): Promise<{ entry: Entry; revision: Revision | null }> {
    const found = await this.store.findShown(shortid);
    return { entry: existing(found?.entry ?? null), revision: found?.revision ?? null };
  }

  /** 404 when the actor may not see unpublished work here, 403 when only this action is refused. */
  async require(actor: Actor, shortid: string, action: Action): Promise<Entry> {
    const entry = await this.load(shortid);
    const facts = factsOf(entry);
    if (!can(actor, 'entry.readUnpublished', facts)) throw notFound();
    if (!can(actor, action, facts))
      throw new ForbiddenException(
        entry.locked
          ? 'An administrator has locked this entry.'
          : 'You do not have permission to do this.',
      );
    return entry;
  }
}
