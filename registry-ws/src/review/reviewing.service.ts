import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { explain } from '../copilot/warnings';
import {
  COPILOT_RUN_MODEL,
  CopilotRun,
  ENTRY_MODEL,
  Entry,
  REVISION_MODEL,
  Revision,
} from '../models';
import { Action, Actor, can } from '../permissions/permissions';
import { AuditLog, People } from '../seams';
import { diffRevisions } from './diff';
import { ReviewingDto } from './dto';
import { NotesService } from './notes.service';
import { ReviewViews } from './ports';
import { EntryHead, factsOf, ReviewScope } from './scope';
import { TrailView } from './trail';

/** Shown to the page as a map from action to yes or no, with the same names as elsewhere. */
const ACTIONS: readonly Action[] = [
  'entry.approve',
  'entry.return',
  'entry.reject',
  'entry.correct',
  'entry.flag',
  'entry.remove',
  'version.hide',
  'version.restore',
  'entry.note',
  'entry.lock',
  'entry.transfer',
  'entry.setJournal',
  'entry.assign',
  'entry.purge',
];

/** Actions that need a submitted copy. */
const NEEDS_SUBMITTED: ReadonlySet<Action> = new Set([
  'entry.approve',
  'entry.return',
  'entry.reject',
]);

/** Actions that need a released version. A removed entry can only be restored. */
const NEEDS_RELEASED: ReadonlySet<Action> = new Set(['entry.flag', 'entry.remove']);

@Injectable()
export class ReviewingService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    @InjectModel(COPILOT_RUN_MODEL) private readonly runs: Model<CopilotRun>,
    private readonly scope: ReviewScope,
    private readonly views: ReviewViews,
    private readonly notes: NotesService,
    private readonly audit: AuditLog,
    private readonly trail: TrailView,
    private readonly people: People,
  ) {}

  async read(actor: Actor, shortid: string): Promise<ReviewingDto> {
    const head = await this.scope.entry(actor, shortid);
    const entry = await this.entries
      .findOne({ _id: head._id })
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Entry>();
    const [working, published] = await this.load(head);
    const shown = working ?? published;
    if (!entry || !shown) throw new NotFoundException('We could not find this entry.');
    const [workingView, publishedView, notes, log, names, warnings] = await Promise.all([
      this.views.working(entry, shown, actor),
      published ? this.views.detail(entry, published, actor) : null,
      this.notes.list(actor, head),
      this.audit.read(String(entry._id), { publicOnly: false }),
      this.people.publicNames([entry.assignedTo]),
      this.warnings(entry),
    ]);
    const assignedTo = entry.assignedTo && names.get(String(entry.assignedTo));
    const marked = working?.state === 'submitted' && (working.possibleDuplicateOf?.length ?? 0) > 0;
    return {
      working: workingView,
      ...(publishedView ? { published: publishedView } : {}),
      diff: working ? diffRevisions(published, working) : [],
      notes,
      trail: await this.trail.events(log.events),
      trailIntact: log.intact,
      locked: head.locked,
      copilotWarnings: explain(warnings),
      ...(assignedTo ? { assignedTo } : {}),
      ...(marked
        ? { duplicateMark: { submitterIsAuthor: working.submitterIsAuthor === true } }
        : {}),
      can: Object.fromEntries(
        ACTIONS.map((action) => [
          action,
          can(actor, action, factsOf(head)) &&
            (!NEEDS_SUBMITTED.has(action) || working?.state === 'submitted') &&
            (!NEEDS_RELEASED.has(action) || published !== undefined) &&
            (action !== 'entry.flag' || !head.withdrawn),
        ]),
      ),
    };
  }

  /** From every recent run on this entry, so that a clean run later does not hide an odd one. */
  private async warnings(entry: Entry): Promise<NonNullable<CopilotRun['warnings']>> {
    const runs = await this.runs
      .find({ entryId: entry._id, 'warnings.0': { $exists: true } })
      .sort({ startedAt: -1 })
      .limit(20)
      .select('warnings')
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Pick<CopilotRun, 'warnings'>[]>();
    return runs.flatMap((run) => run.warnings ?? []);
  }

  private async load(entry: EntryHead): Promise<[Revision | undefined, Revision | undefined]> {
    const ids = [entry.workingRevisionId, entry.publishedRevisionId].filter((id) => id !== null);
    const found = await this.revisions
      .find({ _id: { $in: ids }, entryId: entry._id })
      .limit(2)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Revision[]>();
    const pick = (id: unknown) => found.find((revision) => String(revision._id) === String(id));
    return [pick(entry.workingRevisionId), pick(entry.publishedRevisionId)];
  }
}
