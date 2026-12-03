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
import {
  Account,
  ACCOUNT_MODEL,
  CLAIM_REQUEST_MODEL,
  ClaimRequest,
  ClaimRequestState,
  Entry,
  ENTRY_MODEL,
  Revision,
  REVISION_MODEL,
} from '../models';
import { mayClaimAtOnce } from '../permissions/claims';
import { Actor, can } from '../permissions/permissions';
import { AuditLog, OwnershipTransfer } from '../seams';
import type { ClaimRequestDto, MyClaimRequestDto } from './dto';
import { FORMER, UNNAMED } from './text';
import { verifiedOrcidOf } from './verified-orcid';

const MAX_OPEN_EACH = 20;
const DUPLICATE_KEY = 11000;

type EntryRow = Pick<
  Entry,
  | '_id'
  | 'shortid'
  | 'ownerId'
  | 'locked'
  | 'purgedAt'
  | 'withdrawn'
  | 'publishedRevisionId'
  | 'workingRevisionId'
  | 'legacy'
>;
type PersonRow = Pick<Account, '_id' | 'displayName' | 'orcid' | 'identities' | 'deletedAt'>;
type Paper = { title: string; authors: string; authorOrcids: string[] };

const ENTRY_FIELDS =
  'shortid ownerId locked purgedAt withdrawn publishedRevisionId workingRevisionId legacy.ownerOrcid';

const requestStream = (id: Types.ObjectId): string => `claim-request:${String(id)}`;

/**
 * Requests to take over an entry that a person cannot claim at once, and an admin's answer.
 * Decision 0009. Approving uses the admin transfer, so the entry's trail records it.
 */
@Injectable()
export class ClaimRequestsService {
  constructor(
    @InjectModel(CLAIM_REQUEST_MODEL) private readonly requests: Model<ClaimRequest>,
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditLog,
    private readonly transfers: OwnershipTransfer,
  ) {}

  async create(
    actor: Actor,
    input: { entryId: string; message?: string },
  ): Promise<MyClaimRequestDto> {
    if (actor.suspended || actor.viaToken)
      throw new ForbiddenException('Please sign in on the website to ask for an entry.');
    const entry = await this.entries
      .findOne({ shortid: { $eq: input.entryId } })
      .select(ENTRY_FIELDS)
      .maxTimeMS(this.ms)
      .lean<EntryRow>();
    // Only released entries can be asked for, so this says nothing about drafts.
    if (!entry || entry.purgedAt || entry.withdrawn || !entry.publishedRevisionId)
      throw new NotFoundException('There is no released entry with this id.');
    const requestedBy = new Types.ObjectId(actor.accountId);
    if (entry.ownerId?.equals(requestedBy)) throw new ConflictException('This entry is yours.');
    const [paper, person] = await Promise.all([
      this.paper(entry.publishedRevisionId),
      this.person(requestedBy),
    ]);
    if (mayClaimAtOnce(verifiedOrcidOf(this.config.signingKey, person), this.facts(entry, paper)))
      throw new ConflictException(
        'You can claim this entry yourself, because your ORCID iD matches it.',
      );
    const open = await this.requests
      .countDocuments({ requestedBy, state: 'open' })
      .maxTimeMS(this.ms);
    if (open >= MAX_OPEN_EACH)
      throw new HttpException(
        'You have many open requests, so please wait until an admin has answered them.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const row: ClaimRequest = {
      _id: new Types.ObjectId(),
      entryId: entry._id,
      requestedBy,
      message: oneLine(input.message),
      state: 'open',
      createdAt: new Date(),
    };
    try {
      await this.requests.create(row);
    } catch (err) {
      if ((err as { code?: unknown }).code === DUPLICATE_KEY)
        throw new ConflictException(
          'You already asked to take over this entry, and an admin will answer.',
        );
      throw err;
    }
    await this.audit.append({
      stream: requestStream(row._id),
      actor,
      actorRole: 'owner',
      action: 'claim-request.made',
      detail: { entry: entry.shortid },
      isPublic: false,
    });
    return this.mine(row, entry.shortid, paper.title);
  }

  /** The person's own requests, newest first. */
  async listMine(actor: Actor): Promise<MyClaimRequestDto[]> {
    const rows = await this.requests
      .find({ requestedBy: new Types.ObjectId(actor.accountId) })
      .sort({ createdAt: -1, _id: -1 })
      .limit(50)
      .maxTimeMS(this.ms)
      .lean<ClaimRequest[]>();
    const entries = await this.entryRows(rows.map((r) => r.entryId));
    const papers = await this.papers([...entries.values()].map((e) => e.publishedRevisionId));
    return rows.map((row) => {
      const entry = entries.get(String(row.entryId));
      const paper = entry && papers.get(String(entry.publishedRevisionId));
      return this.mine(row, entry?.shortid ?? '', paper?.title ?? '');
    });
  }

  async list(
    actor: Actor,
    query: { state?: ClaimRequestState; skip: number; limit: number },
  ): Promise<ClaimRequestDto[]> {
    this.check(actor);
    const rows = await this.requests
      .find(query.state ? { state: { $eq: query.state } } : {})
      .sort({ createdAt: -1, _id: -1 })
      .skip(Math.max(query.skip, 0))
      .limit(Math.min(Math.max(query.limit, 1), 100))
      .maxTimeMS(this.ms)
      .lean<ClaimRequest[]>();
    return this.views(rows);
  }

  async countOpen(actor: Actor): Promise<number> {
    this.check(actor);
    return this.requests.countDocuments({ state: 'open' }).maxTimeMS(this.ms);
  }

  /** Approving gives the entry to the person through the admin transfer. Declining needs a reason. */
  async decide(
    actor: Actor,
    id: string,
    input: { state: 'approved' | 'declined'; reason?: string },
  ): Promise<ClaimRequestDto> {
    this.check(actor);
    if (!isValidObjectId(id)) throw new NotFoundException('There is no such request.');
    const reason = oneLine(input.reason);
    if (input.state === 'declined' && !reason)
      throw new BadRequestException('Please give a reason, which the person will see.');
    const _id = new Types.ObjectId(id);
    const decidedAt = new Date();
    const row = await this.requests
      .findOneAndUpdate(
        { _id, state: 'open' },
        {
          $set: {
            state: input.state,
            decidedBy: new Types.ObjectId(actor.accountId),
            decidedAt,
            ...(reason ? { reason } : {}),
          },
        },
        { returnDocument: 'after' },
      )
      .maxTimeMS(this.ms)
      .lean<ClaimRequest>();
    if (!row) {
      const exists = await this.requests.exists({ _id }).maxTimeMS(this.ms);
      if (!exists) throw new NotFoundException('There is no such request.');
      throw new ConflictException('This request has already been answered, so reload the list.');
    }
    if (row.state === 'approved') await this.approve(actor, row, reason);
    await this.audit.append({
      stream: requestStream(row._id),
      actor,
      actorRole: 'admin',
      action: 'claim-request.decided',
      detail: { state: row.state },
      ...(reason ? { reason } : {}),
      isPublic: false,
    });
    return (await this.views([row]))[0]!;
  }

  private async approve(actor: Actor, row: ClaimRequest, reason: string): Promise<void> {
    const entry = await this.entries
      .findById(row.entryId)
      .select('shortid')
      .maxTimeMS(this.ms)
      .lean<Pick<Entry, 'shortid'>>();
    try {
      if (!entry) throw new NotFoundException('The entry of this request no longer exists.');
      await this.transfers.transfer(actor, entry.shortid, {
        accountId: String(row.requestedBy),
        reason: `Claim request approved${reason ? `: ${reason}` : ''}`,
      });
    } catch (err) {
      // The request stays open when the entry did not move.
      await this.requests
        .updateOne(
          { _id: row._id, state: 'approved' },
          { $set: { state: 'open' }, $unset: { decidedBy: 1, decidedAt: 1, reason: 1 } },
        )
        .maxTimeMS(this.ms);
      throw err;
    }
  }

  private check(actor: Actor): void {
    if (!can(actor, 'claim.review')) throw new ForbiddenException('Only a DOME admin can do this.');
  }

  private get ms(): number {
    return this.config.mongo.maxTimeMs;
  }

  private facts(entry: EntryRow, paper: Paper) {
    return {
      ownerId: entry.ownerId ? String(entry.ownerId) : null,
      locked: entry.locked,
      purged: Boolean(entry.purgedAt),
      v1OwnerOrcid: entry.legacy?.ownerOrcid,
      authorOrcids: paper.authorOrcids,
    };
  }

  private mine(row: ClaimRequest, shortid: string, title: string): MyClaimRequestDto {
    return {
      id: String(row._id),
      entry: { id: shortid, title },
      state: row.state,
      createdAt: row.createdAt,
      ...(row.decidedAt ? { decidedAt: row.decidedAt } : {}),
      ...(row.reason ? { reason: row.reason } : {}),
    };
  }

  private async person(id: Types.ObjectId): Promise<PersonRow | null> {
    return this.accounts
      .findById(id)
      .select({ displayName: 1, orcid: 1, identities: 1, deletedAt: 1 })
      .maxTimeMS(this.ms)
      .lean<PersonRow>();
  }

  private async entryRows(ids: Types.ObjectId[]): Promise<Map<string, EntryRow>> {
    if (!ids.length) return new Map();
    const rows = await this.entries
      .find({ _id: { $in: ids } })
      .select(ENTRY_FIELDS)
      .limit(ids.length)
      .maxTimeMS(this.ms)
      .lean<EntryRow[]>();
    return new Map(rows.map((r) => [String(r._id), r]));
  }

  private async paper(id: Types.ObjectId | null): Promise<Paper> {
    return (
      (await this.papers([id])).get(String(id)) ?? { title: '', authors: '', authorOrcids: [] }
    );
  }

  /** Title, authors and author iDs of each revision that is not hidden. */
  private async papers(ids: (Types.ObjectId | null)[]): Promise<Map<string, Paper>> {
    const wanted = ids.filter((id) => id !== null);
    if (!wanted.length) return new Map();
    const rows = await this.revisions
      .find({ _id: { $in: wanted }, hidden: { $exists: false } })
      .select({ 'publication.title': 1, 'publication.authors': 1, 'publication.authorOrcids': 1 })
      .limit(wanted.length)
      .maxTimeMS(this.ms)
      .lean<Pick<Revision, '_id' | 'publication'>[]>();
    return new Map(
      rows.map((r) => {
        const p = r.publication ?? {};
        return [
          String(r._id),
          {
            title: typeof p.title === 'string' ? p.title : '',
            authors: typeof p.authors === 'string' ? p.authors : '',
            authorOrcids: Array.isArray(p.authorOrcids)
              ? p.authorOrcids.filter((x) => typeof x === 'string')
              : [],
          },
        ];
      }),
    );
  }

  private async views(rows: ClaimRequest[]): Promise<ClaimRequestDto[]> {
    if (!rows.length) return [];
    const entries = await this.entryRows(rows.map((r) => r.entryId));
    const people = [
      ...rows.flatMap((r) => [r.requestedBy, r.decidedBy]),
      ...[...entries.values()].map((e) => e.ownerId),
    ].filter((id): id is Types.ObjectId => Boolean(id));
    const [papers, persons] = await Promise.all([
      this.papers([...entries.values()].map((e) => e.publishedRevisionId ?? e.workingRevisionId)),
      this.accounts
        .find({ _id: { $in: people } })
        .select({ displayName: 1, orcid: 1, identities: 1, deletedAt: 1 })
        .limit(people.length)
        .maxTimeMS(this.ms)
        .lean<PersonRow[]>(),
    ]);
    const byId = new Map(persons.map((p) => [String(p._id), p]));
    const name = (id: Types.ObjectId) => {
      const p = byId.get(String(id));
      return { id: String(id), name: p?.deletedAt ? FORMER : p?.displayName || UNNAMED };
    };
    return rows.map((row) => {
      const entry = entries.get(String(row.entryId));
      const paper =
        entry && papers.get(String(entry.publishedRevisionId ?? entry.workingRevisionId));
      const requester = byId.get(String(row.requestedBy));
      const orcid = requester ? verifiedOrcidOf(this.config.signingKey, requester) : null;
      return {
        id: String(row._id),
        state: row.state,
        createdAt: row.createdAt,
        message: row.message,
        ...(row.decidedAt ? { decidedAt: row.decidedAt } : {}),
        ...(row.decidedBy ? { decidedBy: name(row.decidedBy) } : {}),
        ...(row.reason ? { reason: row.reason } : {}),
        requester: { ...name(row.requestedBy), orcid },
        entry: entry
          ? {
              id: entry.shortid,
              title: paper?.title ?? '',
              authors: paper?.authors ?? '',
              owner: entry.ownerId ? name(entry.ownerId) : null,
              locked: entry.locked,
              removed: Boolean(entry.withdrawn || entry.purgedAt),
            }
          : null,
        hints: {
          nameInAuthors: surnameIn(requester?.displayName ?? '', paper?.authors ?? ''),
          orcidInAuthors: orcid !== null && (paper?.authorOrcids.includes(orcid) ?? false),
          orcidIsV1Owner: orcid !== null && entry?.legacy?.ownerOrcid === orcid,
        },
      };
    });
  }
}

/** Plain text on one line, without control or direction characters. */
const oneLine = (text: string | undefined): string =>
  (text ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Lower case words without accents. */
const words = (text: string): string[] =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);

/** A hint for an admin: the last word of the person's name is a word of the author list. */
export function surnameIn(name: string, authors: string): boolean {
  const surname = words(name).at(-1);
  return surname !== undefined && surname.length > 1 && words(authors).includes(surname);
}
