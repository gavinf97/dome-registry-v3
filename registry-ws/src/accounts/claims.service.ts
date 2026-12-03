import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import type { FilterQuery, Model } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { Account, ACCOUNT_MODEL, Entry, ENTRY_MODEL, Revision, REVISION_MODEL } from '../models';
import type { Actor } from '../permissions/permissions';
import { AuditLog } from '../seams';
import type { ClaimableDto, ClaimResultDto } from './dto';
import { verifiedOrcidOf } from './verified-orcid';

const MAX_LISTED = 1000;

type EntryRow = Pick<
  Entry,
  '_id' | 'shortid' | 'publishedRevisionId' | 'workingRevisionId' | 'rev'
>;

/**
 * Lets a person take entries that the old Registry recorded under their ORCID iD, or whose paper
 * lists it as an author's. Decision 0009, and `mayClaimAtOnce` in src/permissions says the same.
 */
@Injectable()
export class ClaimsService {
  constructor(
    @InjectModel(ACCOUNT_MODEL) private readonly accounts: Model<Account>,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    private readonly audit: AuditLog,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(actor: Actor): Promise<ClaimableDto[]> {
    const orcid = await this.verifiedOrcid(actor);
    if (!orcid) return [];
    const rows = await this.entries
      .find(await this.claimable(orcid))
      .select({ shortid: 1, publishedRevisionId: 1, workingRevisionId: 1 })
      .sort({ _id: 1 })
      .limit(200)
      .lean<EntryRow[]>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    const shown = rows.map((r) => r.publishedRevisionId ?? r.workingRevisionId);
    const revisions = await this.revisions
      .find({ _id: { $in: shown.filter((id) => id !== null) } })
      .select({ publication: 1 })
      .lean<Pick<Revision, '_id' | 'publication'>[]>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    const byId = new Map(revisions.map((r) => [String(r._id), r.publication]));
    return rows.map((row, i) => {
      const p = byId.get(String(shown[i]));
      return {
        id: row.shortid,
        title: p?.title ?? '',
        authors: p?.authors ?? '',
        journal: p?.journal ?? '',
        year: p?.year ?? '',
        doi: p?.doi ?? '',
        published: row.publishedRevisionId !== null,
      };
    });
  }

  async claim(actor: Actor, ids: string[]): Promise<ClaimResultDto> {
    const orcid = await this.verifiedOrcid(actor);
    if (!orcid)
      throw new ForbiddenException(
        'Sign in with ORCID first, as entries are matched by a verified ORCID iD.',
      );
    const result: ClaimResultDto = { claimed: [], refused: [] };
    const filter = await this.claimable(orcid);
    for (const shortid of ids)
      result[(await this.claimOne(actor, filter, shortid)) ? 'claimed' : 'refused'].push(shortid);
    return result;
  }

  private async claimOne(
    actor: Actor,
    filter: FilterQuery<Entry>,
    shortid: string,
  ): Promise<boolean> {
    const ownerId = new Types.ObjectId(actor.accountId);
    const entry = await this.entries
      .findOneAndUpdate(
        { $and: [{ shortid: { $eq: shortid } }, filter] },
        { $set: { ownerId }, $inc: { rev: 1 } },
        { new: true, projection: { rev: 1 }, maxTimeMS: this.config.mongo.maxTimeMs },
      )
      .lean<Pick<Entry, '_id' | 'rev'>>();
    if (!entry) return false;
    try {
      await this.audit.append({
        stream: String(entry._id),
        actor,
        actorRole: 'owner',
        action: 'entry.claimed',
        isPublic: true,
      });
    } catch (err) {
      // No change without a trail. Put the entry back if nobody touched it since.
      await this.entries
        .updateOne(
          { _id: entry._id, ownerId, rev: entry.rev },
          { $set: { ownerId: null }, $inc: { rev: 1 } },
        )
        .maxTimeMS(this.config.mongo.maxTimeMs);
      throw err;
    }
    return true;
  }

  /** The shown revision must list the iD: the released one, or the only copy of an unreleased one. */
  private async claimable(orcid: string): Promise<FilterQuery<Entry>> {
    const listed = await this.revisions
      .find({ 'publication.authorOrcids': orcid })
      .select({ _id: 1 })
      .limit(MAX_LISTED)
      .lean<Pick<Revision, '_id'>[]>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    const ids = listed.map((r) => r._id);
    return {
      ownerId: null,
      locked: false,
      purgedAt: { $exists: false },
      $or: [
        { 'legacy.ownerOrcid': orcid },
        ...(ids.length
          ? [
              { publishedRevisionId: { $in: ids } },
              { publishedRevisionId: null, workingRevisionId: { $in: ids } },
            ]
          : []),
      ],
    };
  }

  private async verifiedOrcid(actor: Actor): Promise<string | null> {
    const row = await this.accounts
      .findById(actor.accountId)
      .select({ orcid: 1, identities: 1 })
      .lean<Pick<Account, '_id' | 'orcid' | 'identities'>>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    return verifiedOrcidOf(this.config.signingKey, row);
  }
}

