import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isEmail } from 'class-validator';
import type { Model, UpdateQuery } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { JOURNAL_MODEL } from '../models';
import type { Journal } from '../models';
import { Actor, can } from '../permissions/permissions';
import { AuditLog } from '../seams';
import { GrantReader, journalStream } from './grant-reader.service';
import { journalKey, normaliseIssn } from './journal-key';
import { ADMIN_LIST_VERSION } from './journal-loader';
import { JournalItem, JournalsService } from './journals.service';

export type AdminJournalView = JournalItem & { alertMailbox?: string };

const DUPLICATE_KEY = 11000;
const MAX_RESULTS = 500;

/** Opens and closes journals for delegated review, and adds journals the list does not hold. */
@Injectable()
export class JournalAdminService {
  constructor(
    @InjectModel(JOURNAL_MODEL) private readonly journals: Model<Journal>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly directory: JournalsService,
    private readonly grants: GrantReader,
    private readonly audit: AuditLog,
  ) {}

  /** `active` set lists those journals. Otherwise a search, or the open journals without one. */
  async list(
    actor: Actor,
    query: { q?: string; active?: boolean; skip: number; limit: number },
  ): Promise<AdminJournalView[]> {
    this.check(actor);
    const skip = Math.min(Math.max(query.skip, 0), MAX_RESULTS);
    const limit = Math.min(Math.max(query.limit, 1), 100);
    const found = (await this.directory.search(query.q ?? '', MAX_RESULTS)).filter(
      (j) => query.active === undefined || j.active === query.active,
    );
    return this.withMailbox(found.slice(skip, skip + limit));
  }

  create(
    actor: Actor,
    input: { name: string; issns: string[]; kind: Journal['kind'] },
  ): Promise<AdminJournalView> {
    return this.addLocal(actor, input);
  }

  async addLocal(
    actor: Actor,
    input: { name: string; issns: string[]; kind: Journal['kind'] },
  ): Promise<AdminJournalView> {
    this.check(actor);
    const name = input.name.replace(/\s+/g, ' ').trim().slice(0, 300);
    const key = journalKey(name);
    const slug = name
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    if (!key || !slug) throw new BadRequestException('Please give a name with letters or digits.');
    const issns = input.issns.map((value) => {
      const issn = normaliseIssn(value);
      if (!issn)
        throw new BadRequestException('One ISSN is not valid, please check it and try again.');
      return issn;
    });
    const index = await this.directory.loaded();
    const taken = [...index.all()].find(
      (j) => j.keys.includes(key) || j.issns.some((i) => issns.includes(i)),
    );
    if (taken)
      throw new ConflictException(
        `${taken.name} already uses this name or ISSN. Use that journal.`,
      );

    const row: Journal = {
      _id: `local:${slug}`,
      name,
      issns: [...new Set(issns)].sort(),
      aliases: [],
      keys: [key],
      kind: input.kind,
      active: false,
      listVersion: ADMIN_LIST_VERSION,
    };
    try {
      await this.journals.create(row);
    } catch (err) {
      if ((err as { code?: unknown }).code === DUPLICATE_KEY)
        throw new ConflictException('A journal with this name was already added.');
      throw err;
    }
    await this.directory.changed(row._id);
    await this.record(actor, row._id, 'journal.added', { name: row.name });
    return this.view(row._id);
  }

  async update(
    actor: Actor,
    id: string,
    input: { active?: boolean; alertMailbox?: string | null },
  ): Promise<AdminJournalView> {
    this.check(actor);
    if (input.active === undefined && input.alertMailbox === undefined)
      throw new BadRequestException('Nothing to change was sent.');
    if (input.alertMailbox !== undefined) await this.setMailbox(actor, id, input.alertMailbox);
    if (input.active !== undefined) await this.setActive(actor, id, input.active);
    return this.view(id);
  }

  /** Closing a journal ends the rights of its curators at once. Their grants are kept. */
  async setActive(actor: Actor, id: string, active: boolean): Promise<AdminJournalView> {
    this.check(actor);
    const before = await this.change(id, { $set: { active } });
    if ((before.active === true) !== active) {
      await this.directory.changed(id);
      this.grants.forget(id);
      await this.record(actor, id, active ? 'journal.opened' : 'journal.closed');
    }
    return this.view(id);
  }

  async setMailbox(actor: Actor, id: string, mailbox: string | null): Promise<AdminJournalView> {
    this.check(actor);
    const value = mailbox?.trim() || null;
    if (value && (value.length > 254 || !isEmail(value)))
      throw new BadRequestException('Please give one email address.');
    const before = await this.change(
      id,
      value ? { $set: { alertMailbox: value } } : { $unset: { alertMailbox: 1 } },
    );
    // The address itself stays out of the trail.
    if ((before.alertMailbox ?? null) !== value)
      await this.record(actor, id, value ? 'journal.mailbox-set' : 'journal.mailbox-removed');
    return this.view(id);
  }

  private check(actor: Actor): void {
    if (!can(actor, 'journal.manage')) throw new ForbiddenException('Only an admin can do this.');
  }

  /** The row as it was before the change. */
  private async change(id: string, update: UpdateQuery<Journal>): Promise<Journal> {
    const before = await this.journals
      .findOneAndUpdate({ _id: { $eq: id } }, update, { returnDocument: 'before' })
      .select('active alertMailbox')
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Journal>();
    if (!before) throw new NotFoundException('There is no such journal.');
    return before;
  }

  private async view(id: string): Promise<AdminJournalView> {
    const item = await this.directory.find(id);
    if (!item) throw new NotFoundException('There is no such journal.');
    return (await this.withMailbox([item]))[0]!;
  }

  private async withMailbox(items: JournalItem[]): Promise<AdminJournalView[]> {
    if (items.length === 0) return [];
    const rows = await this.journals
      .find({ _id: { $in: items.map((i) => i.id) } })
      .select('alertMailbox')
      .limit(items.length)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Journal[]>();
    const boxes = new Map(rows.map((r) => [r._id, r.alertMailbox]));
    return items.map((item) => {
      const alertMailbox = boxes.get(item.id);
      return { ...item, ...(alertMailbox ? { alertMailbox } : {}) };
    });
  }

  private record(
    actor: Actor,
    id: string,
    action: string,
    detail?: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.append({
      stream: journalStream(id),
      actor,
      actorRole: 'admin',
      action,
      detail,
      isPublic: false,
    });
  }
}
