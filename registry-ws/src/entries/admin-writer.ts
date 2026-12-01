import {
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ACCOUNT_MODEL } from '../models';
import type { Account, Entry, Publication } from '../models';
import { Action, Actor, can } from '../permissions/permissions';
import { JournalDirectory, People } from '../seams';
import type { EntryDetailDto, TombstoneDto } from './dto/views';
import { factsOf, notFound } from './entry-access';
import type {
  AssignInput,
  LockInput,
  PurgeInput,
  SetJournalInput,
  TransferInput,
} from './entry-writer';
import { purgedTombstone } from './marks';
import { clean, fullPublication } from './text';
import { WriterTools } from './writer-tools';

const refused = (path: string, message: string): UnprocessableEntityException =>
  new UnprocessableEntityException({ statusCode: 422, message, problems: [{ path, message }] });

/** Changes that only an admin may make. */
@Injectable()
export class AdminWriter {
  constructor(
    private readonly tools: WriterTools,
    private readonly journals: JournalDirectory,
    private readonly people: People,
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async transfer(actor: Actor, shortid: string, input: TransferInput): Promise<EntryDetailDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.transfer');
    const ownerId = await this.activeAccount(input.accountId);
    return this.change(actor, 'entry.transfer', entry, { ownerId }, 'transferred', {
      reason: clean(input.reason),
      detail: { from: entry.ownerId ? String(entry.ownerId) : null, to: String(ownerId) },
    });
  }

  async lock(actor: Actor, shortid: string, input: LockInput): Promise<EntryDetailDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.lock');
    const { locked } = input;
    const action = locked ? 'locked' : 'unlocked';
    return this.change(actor, 'entry.lock', entry, { locked }, action, {
      reason: clean(input.reason),
    });
  }

  async setJournal(actor: Actor, shortid: string, input: SetJournalInput): Promise<EntryDetailDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.setJournal');
    const { journalId } = input;
    if (journalId !== null && !(await this.journals.get(journalId)))
      throw refused('journalId', 'There is no journal with this id.');
    const set = { journalId, journalSource: 'admin' as const };
    return this.change(actor, 'entry.setJournal', entry, set, 'journal-set', {
      reason: clean(input.reason),
      detail: { from: entry.journalId, to: journalId },
    });
  }

  async assign(actor: Actor, shortid: string, input: AssignInput): Promise<EntryDetailDto> {
    const entry = await this.tools.access.require(actor, shortid, 'entry.assign');
    if (input.accountId === null)
      return this.change(
        actor,
        'entry.assign',
        entry,
        {},
        'assigned',
        { detail: { to: 'nobody' } },
        ['assignedTo'],
      );
    const assignedTo = await this.activeAccount(input.accountId);
    if (!(await this.mayReview(assignedTo, entry)))
      throw refused('accountId', 'This person cannot review this entry.');
    return this.change(actor, 'entry.assign', entry, { assignedTo }, 'assigned', {
      detail: { to: String(assignedTo) },
    });
  }

  /** Points the entry at nothing first, so a crash leaves content that nobody can reach. */
  async purge(actor: Actor, shortid: string, input: PurgeInput): Promise<TombstoneDto> {
    if (!can(actor, 'entry.purge')) throw notFound();
    const entry = await this.tools.store.findEntry(shortid);
    if (!entry) throw notFound();
    if (input.confirm !== entry.shortid)
      throw refused('confirm', 'Type the id of the entry to confirm.');
    let gone: Entry = entry;
    if (!entry.purgedAt) {
      const purgedAt = new Date();
      const publication = await this.publicPublication(entry);
      const purged = await this.tools.store.casEntry(
        entry,
        {
          purgedAt,
          updatedAt: purgedAt,
          ownerId: null,
          journalId: null,
          journalSource: 'none',
          publishedRevisionId: null,
          workingRevisionId: null,
          isAiGenerated: null,
          normalised: {},
          ...(publication && { tombstone: { publication } }),
          // Kept so that a repeated import does not bring the entry back.
          ...(entry.legacy && {
            legacy: { v1Id: entry.legacy.v1Id, sourceHash: entry.legacy.sourceHash },
          }),
        },
        ['withdrawn', 'flag', 'withdrawalRequested', 'assignedTo'],
      );
      if (!purged) throw await this.tools.conflict(shortid);
      gone = purged;
    }
    await this.tools.store.deleteContent(entry._id);
    await this.tools.store.forgetDrafts(entry._id);
    await this.tools.record(actor, 'entry.purge', entry, 'purged', {
      reason: clean(input.reason),
      isPublic: true,
    });
    return purgedTombstone(gone);
  }

  /** What was public of the paper. Hide the last version first when the law asks for that to go too. */
  private async publicPublication(entry: Entry): Promise<Publication | undefined> {
    const revision = await this.tools.store.findRevision(entry.publishedRevisionId);
    return revision && !revision.hidden ? fullPublication(revision.publication) : undefined;
  }

  private async change(
    actor: Actor,
    permission: Action,
    entry: Entry,
    set: Partial<Entry>,
    action: string,
    event: { reason?: string; detail?: Record<string, unknown> },
    unset: (keyof Entry)[] = [],
  ): Promise<EntryDetailDto> {
    const changed = await this.tools.store.casEntry(
      entry,
      { ...set, updatedAt: new Date() },
      unset,
    );
    if (!changed) throw await this.tools.conflict(entry.shortid);
    await this.tools.record(actor, permission, entry, action, event);
    return this.tools.detailView(changed, actor);
  }

  private async activeAccount(id: string): Promise<Types.ObjectId> {
    const account = Types.ObjectId.isValid(id)
      ? await this.accounts
          .findOne({ _id: id, suspended: { $ne: true }, deletedAt: { $exists: false } }, { _id: 1 })
          .maxTimeMS(this.config.mongo.maxTimeMs)
          .lean<Pick<Account, '_id'>>()
      : null;
    if (!account) throw new NotFoundException('There is no active account with this id.');
    return account._id;
  }

  private async mayReview(accountId: Types.ObjectId, entry: Entry): Promise<boolean> {
    const [admins, curatorOf] = await Promise.all([
      this.people.adminIds(),
      this.journals.grantsFor(accountId),
    ]);
    const isAdmin = admins.some((id) => id.equals(accountId));
    const reviewer = { accountId: String(accountId), isAdmin, curatorOf };
    return can(reviewer, 'entry.approve', { ...factsOf(entry), locked: false });
  }
}
