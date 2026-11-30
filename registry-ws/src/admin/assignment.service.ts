import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ENTRY_MODEL, Entry } from '../models';
import { Actor, can } from '../permissions/permissions';
import { EntryHead, factsOf, HEAD_FIELDS } from '../review/scope';
import { JournalDirectory, People } from '../seams';
import { BulkAssignResultDto } from './dto';
import { AdminEntryWriter, View } from './ports';

@Injectable()
export class AssignmentService {
  private readonly logger = new Logger(AssignmentService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    private readonly writer: AdminEntryWriter,
    private readonly people: People,
    private readonly journals: JournalDirectory,
  ) {}

  async assign(actor: Actor, shortid: string, accountId: string | null): Promise<View> {
    const reviewer = accountId === null ? null : await this.reviewer(accountId);
    return this.assignTo(actor, shortid, reviewer);
  }

  /** One failure does not stop the rest. Each entry gets its own result. */
  async assignMany(
    actor: Actor,
    ids: string[],
    accountId: string | null,
  ): Promise<BulkAssignResultDto[]> {
    const reviewer = accountId === null ? null : await this.reviewer(accountId);
    const results: BulkAssignResultDto[] = [];
    for (const id of ids) {
      try {
        await this.assignTo(actor, id, reviewer);
        results.push({ id, ok: true });
      } catch (err) {
        results.push({ id, ok: false, message: this.reason(err) });
      }
    }
    return results;
  }

  private async assignTo(actor: Actor, shortid: string, reviewer: Actor | null): Promise<View> {
    const entry = await this.entries
      .findOne({ shortid }, HEAD_FIELDS)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<EntryHead>();
    if (!entry || entry.purgedAt) throw new NotFoundException('We could not find this entry.');
    if (reviewer && !can(reviewer, 'entry.note', factsOf(entry)))
      throw new UnprocessableEntityException(
        'This person does not review for the journal of this entry. Give them access first.',
      );
    return this.writer.assign(actor, shortid, { accountId: reviewer?.accountId ?? null });
  }

  /** The rights the chosen person holds now. */
  private async reviewer(accountId: string): Promise<Actor> {
    const id = new Types.ObjectId(accountId);
    const [admins, curatorOf] = await Promise.all([
      this.people.adminIds(),
      this.journals.grantsFor(id),
    ]);
    return { accountId, isAdmin: admins.some((admin) => admin.equals(id)), curatorOf };
  }

  private reason(err: unknown): string {
    if (err instanceof HttpException) return err.message;
    this.logger.error(`Assignment failed (${err instanceof Error ? err.name : 'fault'})`);
    return 'We could not assign this entry. Please try again.';
  }
}
