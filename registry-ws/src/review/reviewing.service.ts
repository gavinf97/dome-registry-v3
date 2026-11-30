import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { REVISION_MODEL, Revision } from '../models';
import { Action, Actor, can } from '../permissions/permissions';
import { AuditLog } from '../seams';
import { diffRevisions } from './diff';
import { ReviewingDto } from './dto';
import { NotesService } from './notes.service';
import { ReviewViews } from './ports';
import { EntryHead, factsOf, ReviewScope } from './scope';
import { TrailView } from './trail';

/** Names used by the pages, and the permission behind each one. */
const CAN: Record<string, Action> = {
  approve: 'entry.approve',
  requestChanges: 'entry.requestChanges',
  reject: 'entry.reject',
  correct: 'entry.correct',
  withdraw: 'entry.withdraw',
  hideVersion: 'version.hide',
  restoreVersion: 'version.restore',
  note: 'entry.note',
  lock: 'entry.lock',
  transfer: 'entry.transfer',
  setJournal: 'entry.setJournal',
  assign: 'entry.assign',
  purge: 'entry.purge',
};

/** Actions that need a submitted copy. */
const NEEDS_SUBMITTED = new Set(['approve', 'requestChanges', 'reject']);

@Injectable()
export class ReviewingService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    private readonly scope: ReviewScope,
    private readonly views: ReviewViews,
    private readonly notes: NotesService,
    private readonly audit: AuditLog,
    private readonly trail: TrailView,
  ) {}

  async read(actor: Actor, shortid: string): Promise<ReviewingDto> {
    const entry = await this.scope.entry(actor, shortid);
    const [working, published] = await this.load(entry);
    const [workingView, publishedView, notes, log] = await Promise.all([
      working ? this.views.workingCopy(actor, entry.shortid) : null,
      published ? this.views.detail(actor, entry.shortid) : null,
      this.notes.list(actor, entry),
      this.audit.read(String(entry._id), { publicOnly: false }),
    ]);
    return {
      working: workingView,
      ...(publishedView ? { published: publishedView } : {}),
      diff: working ? diffRevisions(published, working) : [],
      notes,
      trail: await this.trail.events(log.events),
      trailIntact: log.intact,
      can: Object.fromEntries(
        Object.entries(CAN).map(([name, action]) => [
          name,
          can(actor, action, factsOf(entry)) &&
            (!NEEDS_SUBMITTED.has(name) || working?.state === 'submitted'),
        ]),
      ),
    };
  }

  private async load(entry: EntryHead): Promise<[Revision | undefined, Revision | undefined]> {
    const ids = [entry.workingRevisionId, entry.publishedRevisionId].filter((id) => id !== null);
    const found = await this.revisions
      .find({ _id: { $in: ids }, entryId: entry._id }, { state: 1, publication: 1, content: 1 })
      .limit(2)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Revision[]>();
    const pick = (id: unknown) => found.find((revision) => String(revision._id) === String(id));
    return [pick(entry.workingRevisionId), pick(entry.publishedRevisionId)];
  }
}
