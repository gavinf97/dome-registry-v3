import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, JOURNAL_REQUEST_MODEL } from '../models';
import type { Entry, JournalRequest } from '../models';
import { Actor, can } from '../permissions/permissions';
import { Alerts, AuditLog, People } from '../seams';
import { journalStream } from './grant-reader.service';
import { normaliseIssn } from './journal-key';
import { JournalsService } from './journals.service';

export interface JournalRequestView {
  id: string;
  name: string;
  issn?: string;
  url?: string;
  /** The short id of the entry that prompted the request. */
  entryId?: string;
  requestedBy: { id: string; name: string; orcid?: string };
  createdAt: Date;
  state: JournalRequest['state'];
  /** Set in the answer to a decision that added or chose a journal. */
  journalId?: string;
}

const MAX_OPEN_EACH = 20;

/** Lets a signed-in person ask for a journal the list does not hold, and an admin answer. */
@Injectable()
export class JournalRequestService {
  constructor(
    @InjectModel(JOURNAL_REQUEST_MODEL) private readonly requests: Model<JournalRequest>,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly directory: JournalsService,
    private readonly audit: AuditLog,
    private readonly people: People,
    private readonly alerts: Alerts,
  ) {}

  async create(
    actor: Actor,
    input: { name: string; issn?: string; url?: string; entryId?: string },
  ): Promise<{ id: string; state: 'open' }> {
    // permissions.ts has no action for this yet. Any signed-in person in good standing may ask.
    if (actor.suspended || actor.viaToken)
      throw new ForbiddenException('Please sign in on the website to ask for a journal.');
    const name = input.name.replace(/\s+/g, ' ').trim();
    if (!name) throw new BadRequestException('Please give the name of the journal.');
    const issn = input.issn?.trim() ? normaliseIssn(input.issn) : undefined;
    if (issn === null)
      throw new BadRequestException('The ISSN is not valid, so check it or leave it empty.');
    const url = input.url?.trim() ? webAddress(input.url.trim()) : undefined;
    const entry = input.entryId ? await this.editableEntry(actor, input.entryId) : undefined;
    const requestedBy = new Types.ObjectId(actor.accountId);
    const open = await this.requests
      .countDocuments({ requestedBy, state: 'open' })
      .maxTimeMS(this.config.mongo.maxTimeMs);
    if (open >= MAX_OPEN_EACH)
      throw new HttpException(
        'You have many open requests, please wait until an admin has answered them.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const row: JournalRequest = {
      _id: new Types.ObjectId(),
      name,
      ...(issn ? { issn } : {}),
      ...(url ? { url } : {}),
      ...(entry ? { entryId: entry._id } : {}),
      requestedBy,
      state: 'open',
      createdAt: new Date(),
    };
    await this.requests.create(row);
    await this.audit.append({
      stream: requestStream(row._id),
      actor,
      actorRole: 'owner',
      action: 'journal-request.made',
      isPublic: false,
    });
    await this.alerts.toAdmins(
      'journal-requested',
      { journal: name },
      `journal-requested:${String(row._id)}`,
    );
    return { id: String(row._id), state: 'open' };
  }

  async list(
    actor: Actor,
    query: { state?: JournalRequest['state']; skip: number; limit: number },
  ): Promise<JournalRequestView[]> {
    this.check(actor);
    const rows = await this.requests
      .find(query.state ? { state: { $eq: query.state } } : {})
      .select('name issn url requestedBy entryId state createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip(Math.max(query.skip, 0))
      .limit(Math.min(Math.max(query.limit, 1), 100))
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<JournalRequest[]>();
    return this.views(rows);
  }

  /** Records the answer. Setting the journal of the entry is a separate admin action. */
  async decide(
    actor: Actor,
    id: string,
    input: { state: JournalRequest['state']; journalId?: string },
  ): Promise<JournalRequestView> {
    this.check(actor);
    if (!isValidObjectId(id)) throw new NotFoundException('There is no such request.');
    const journal = input.journalId ? await this.directory.get(input.journalId) : null;
    if (input.journalId && !journal) throw new NotFoundException('There is no such journal.');
    if (input.state === 'added' && !journal)
      throw new BadRequestException('Please name the journal that answers this request.');
    const from: JournalRequest['state'][] =
      input.state === 'open' ? ['added', 'declined'] : ['open'];
    const row = await this.requests
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id), state: { $in: from } },
        { $set: { state: input.state } },
        { returnDocument: 'after' },
      )
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<JournalRequest>();
    if (!row) {
      const exists = await this.requests
        .exists({ _id: new Types.ObjectId(id) })
        .maxTimeMS(this.config.mongo.maxTimeMs);
      if (!exists) throw new NotFoundException('There is no such request.');
      throw new ConflictException(
        'This request has already been answered, please reload the list.',
      );
    }
    await this.audit.append({
      stream: journal ? journalStream(journal.id) : requestStream(row._id),
      actor,
      actorRole: 'admin',
      action: 'journal-request.decided',
      detail: { requestId: String(row._id), state: row.state },
      isPublic: false,
    });
    const view = (await this.views([row]))[0]!;
    return { ...view, ...(journal ? { journalId: journal.id } : {}) };
  }

  private check(actor: Actor): void {
    if (!can(actor, 'journal.manage')) throw new ForbiddenException('Only an admin can do this.');
  }

  /** An entry the caller may not edit gives 404, so this route says nothing about other entries. */
  private async editableEntry(actor: Actor, shortid: string): Promise<Entry> {
    const entry = await this.entries
      .findOne({ shortid: { $eq: shortid } })
      .select('ownerId journalId locked purgedAt withdrawn sentAt publishedRevisionId')
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Entry>();
    const allowed =
      entry &&
      can(actor, 'entry.edit', {
        ownerId: entry.ownerId ? String(entry.ownerId) : null,
        journalId: entry.journalId,
        locked: entry.locked,
        purged: Boolean(entry.purgedAt),
        removed: Boolean(entry.withdrawn),
        sent: Boolean(entry.sentAt ?? entry.publishedRevisionId),
      });
    if (!allowed) throw new NotFoundException('There is no such entry.');
    return entry;
  }

  private async views(rows: JournalRequest[]): Promise<JournalRequestView[]> {
    if (rows.length === 0) return [];
    const entryIds = rows.map((r) => r.entryId).filter((id) => id !== undefined);
    const [names, entries] = await Promise.all([
      this.people.publicNames(rows.map((r) => r.requestedBy)),
      this.entries
        .find({ _id: { $in: entryIds } })
        .select('shortid')
        .limit(Math.max(entryIds.length, 1))
        .maxTimeMS(this.config.mongo.maxTimeMs)
        .lean<Entry[]>(),
    ]);
    const shortids = new Map(entries.map((e) => [String(e._id), e.shortid]));
    return rows.map((r) => {
      const shortid = r.entryId ? shortids.get(String(r.entryId)) : undefined;
      return {
        id: String(r._id),
        name: r.name,
        ...(r.issn ? { issn: r.issn } : {}),
        ...(r.url ? { url: r.url } : {}),
        ...(shortid ? { entryId: shortid } : {}),
        requestedBy: names.get(String(r.requestedBy)) ?? {
          id: String(r.requestedBy),
          name: 'A registered user',
        },
        createdAt: r.createdAt,
        state: r.state,
      };
    });
  }
}

const requestStream = (id: Types.ObjectId): string => `journal-request:${String(id)}`;

/** A plain web address. It is stored as text and the service never opens it. */
function webAddress(value: string): string {
  try {
    const url = new URL(value);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password)
      return url.href.slice(0, 500);
  } catch {
    // Answered below.
  }
  throw new BadRequestException('The web address must start with https:// or http://.');
}
