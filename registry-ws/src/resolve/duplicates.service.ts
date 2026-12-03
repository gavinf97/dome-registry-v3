import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { authorOrcidsOf } from '../entries/text';
import { ENTRY_MODEL, REVISION_MODEL } from '../models';
import type { Entry, Revision } from '../models';
import { relationTo } from '../permissions/claims';
import { People } from '../seams';
import type { DuplicateDto } from './dto';
import type { NormalisedIds } from './identifiers';

const MAX_DUPLICATES = 20;

/** Entries for the same paper. Shows published entries and the caller's own, and nothing else. */
@Injectable()
export class DuplicatesService {
  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly people: People,
  ) {}

  async find(ids: NormalisedIds, accountId: string): Promise<DuplicateDto[]> {
    const same = (['doi', 'pmid', 'pmcid'] as const).flatMap((field) =>
      ids[field] ? [{ [`normalised.${field}`]: { $eq: ids[field] } }] : [],
    );
    if (same.length === 0) return [];
    const owner = new Types.ObjectId(accountId);
    const rows = await this.entries
      .find({
        $and: [
          { $or: same },
          {
            $or: [{ publishedRevisionId: { $ne: null }, withdrawn: null }, { ownerId: owner }],
          },
          { purgedAt: null },
        ],
      })
      .select(
        'shortid ownerId publishedRevisionId workingRevisionId withdrawn locked legacy.ownerOrcid',
      )
      .sort({ createdAt: 1, _id: 1 })
      .limit(MAX_DUPLICATES)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Entry[]>();
    if (rows.length === 0) return [];

    const shown = rows.map((row) => ({
      row,
      // Another person's working copy is never read, even when their entry is published.
      revision:
        (row.ownerId?.equals(owner) ? row.workingRevisionId : null) ?? row.publishedRevisionId,
    }));
    const [revisions, orcid] = await Promise.all([
      this.revisions
        .find({ _id: { $in: shown.map((s) => s.revision).filter((id) => id !== null) } })
        .select('publication.title publication.authorOrcids')
        .limit(MAX_DUPLICATES)
        .maxTimeMS(this.config.mongo.maxTimeMs)
        .lean<Revision[]>(),
      this.people.verifiedOrcid(accountId),
    ]);
    const byId = new Map(revisions.map((r) => [String(r._id), r.publication]));
    return shown.flatMap(({ row, revision }) => {
      // An entry with neither pointer is a discarded draft.
      if (!revision) return [];
      const publication = byId.get(String(revision));
      const title = publication?.title;
      const relation = relationTo(accountId, orcid, {
        ownerId: row.ownerId ? String(row.ownerId) : null,
        locked: Boolean(row.locked),
        purged: false,
        v1OwnerOrcid: row.legacy?.ownerOrcid,
        authorOrcids: authorOrcidsOf(publication),
      });
      return [
        {
          id: row.shortid,
          title: typeof title === 'string' && title ? title : 'Untitled entry',
          relation,
        },
      ];
    });
  }
}
