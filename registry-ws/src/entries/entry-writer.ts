import { Injectable } from '@nestjs/common';
import type { FlagKind } from '../models';
import type { Actor } from '../permissions/permissions';
import type { AnswerInputDto, PublicationInputDto } from './dto/inputs';
import { AdminWriter } from './admin-writer';
import type { DetailChange } from './detail-changes';
import { DraftWriter } from './draft-writer';
import type { EntryDetailDto, TombstoneDto, WorkingCopyDto } from './dto/views';
import { ReviewWriter } from './review-writer';
import { StatusWriter } from './status-writer';
import { SubmitWriter } from './submit-writer';

export interface CreateInput {
  identifier?: string;
  publication?: PublicationInputDto;
}
export interface RevInput {
  rev: number;
}
export interface SaveInput extends RevInput {
  publication?: PublicationInputDto;
  answers?: AnswerInputDto[];
  details?: DetailChange[];
  changeNote?: string;
}
export interface SubmitInput extends RevInput {
  changeNote?: string;
  submitterIsAuthor?: boolean;
}
export interface PublishInput extends RevInput {
  /** Sent to the owner as a message. */
  note?: string;
}
export interface MessageInput extends RevInput {
  message: string;
}
export interface CorrectInput extends RevInput {
  publication?: PublicationInputDto;
  answers?: Pick<AnswerInputDto, 'path' | 'value'>[];
  details?: Pick<DetailChange, 'path' | 'key' | 'value'>[];
  reason: string;
}
export interface ReasonInput {
  reason: string;
}
export interface FlagInput extends ReasonInput {
  kind: FlagKind;
}
export interface VersionInput extends ReasonInput {
  version: number;
}
export interface TransferInput extends ReasonInput {
  accountId: string;
}
export interface LockInput extends ReasonInput {
  locked: boolean;
}
export interface SetJournalInput extends ReasonInput {
  journalId: string | null;
}
export interface AssignInput {
  accountId: string | null;
}
export interface PurgeInput extends ReasonInput {
  /** Must equal the short id. */
  confirm: string;
}

/**
 * The one way to change an entry. Every method checks `can()`, writes the trail, computes the score
 * again and queues the alerts.
 *
 * Errors, for every method:
 * - 404 when the actor may not see the unpublished state of the entry, so its existence stays private
 * - 403 when the actor may see it and may not do this
 * - 409 when `rev` is old or the state has moved on. The body carries `current`
 * - 410 when the entry was purged
 * - 422 with `problems` when a rule is not met
 */
@Injectable()
export class EntryWriter {
  constructor(
    private readonly drafts: DraftWriter,
    private readonly submissions: SubmitWriter,
    private readonly reviews: ReviewWriter,
    private readonly status: StatusWriter,
    private readonly admin: AdminWriter,
  ) {}

  /** Starts an entry owned by the actor. The journal comes from the identifier. */
  create(actor: Actor, input: CreateInput): Promise<WorkingCopyDto> {
    return this.drafts.create(actor, input);
  }

  /** Opens a working copy of the published version, or returns the open one. */
  openWorking(actor: Actor, shortid: string, input: RevInput): Promise<WorkingCopyDto> {
    return this.drafts.openWorking(actor, shortid, input);
  }

  /** Saves named fields. Opens a working copy first when the entry has none. */
  save(actor: Actor, shortid: string, input: SaveInput): Promise<WorkingCopyDto> {
    return this.drafts.save(actor, shortid, input);
  }

  /** Sends the working copy to the reviewers. */
  submit(actor: Actor, shortid: string, input: SubmitInput): Promise<WorkingCopyDto> {
    return this.submissions.submit(actor, shortid, input);
  }

  /** Takes a submitted copy back to draft. */
  unsubmit(actor: Actor, shortid: string, input: RevInput): Promise<WorkingCopyDto> {
    return this.submissions.unsubmit(actor, shortid, input);
  }

  /** Discards the working copy. An entry that was never published leaves every list. */
  discard(actor: Actor, shortid: string, input: RevInput): Promise<void> {
    return this.submissions.discard(actor, shortid, input);
  }

  /** Approves the submitted copy and publishes it as the next version. */
  publish(actor: Actor, shortid: string, input: PublishInput): Promise<EntryDetailDto> {
    return this.reviews.publish(actor, shortid, input);
  }

  /** Returns the submitted copy to draft, with a message for its owner. */
  returnToDraft(actor: Actor, shortid: string, input: MessageInput): Promise<WorkingCopyDto> {
    return this.reviews.returnToDraft(actor, shortid, input);
  }

  /** Declines the submitted copy. The owner may revise it and submit again. */
  reject(actor: Actor, shortid: string, input: MessageInput): Promise<WorkingCopyDto> {
    return this.reviews.reject(actor, shortid, input);
  }

  /** Puts a notice on a published entry, or replaces the one it has. Its answers stay public. */
  flag(actor: Actor, shortid: string, input: FlagInput): Promise<EntryDetailDto> {
    return this.status.flag(actor, shortid, input);
  }

  /** Takes the notice away. */
  unflag(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    return this.status.unflag(actor, shortid, input);
  }

  /** Takes the answers of a published entry out of public view. Nothing is deleted. */
  remove(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    return this.status.remove(actor, shortid, input);
  }

  /** Shows a removed entry again. */
  restore(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    return this.status.restore(actor, shortid, input);
  }

  /** The owner asks for a published entry to be flagged or removed. */
  requestRemoval(actor: Actor, shortid: string, input: ReasonInput): Promise<EntryDetailDto> {
    return this.status.requestRemoval(actor, shortid, input);
  }

  /** Hides one published version from the public. The list still shows that it existed. */
  hideVersion(actor: Actor, shortid: string, input: VersionInput): Promise<EntryDetailDto> {
    return this.status.hideVersion(actor, shortid, input);
  }

  /** Shows a hidden version again. */
  unhideVersion(actor: Actor, shortid: string, input: VersionInput): Promise<EntryDetailDto> {
    return this.status.unhideVersion(actor, shortid, input);
  }

  /** Makes a submitted working copy from an old version. 409 when a working copy is open. */
  restoreVersion(actor: Actor, shortid: string, input: VersionInput): Promise<WorkingCopyDto> {
    return this.reviews.restoreVersion(actor, shortid, input);
  }

  /**
   * Corrects a submitted copy when there is one, and returns the WorkingCopy. Otherwise publishes a
   * corrected version attributed to the actor, and returns the EntryDetail. For a published version
   * `rev` is its version number.
   */
  correct(
    actor: Actor,
    shortid: string,
    input: CorrectInput,
  ): Promise<WorkingCopyDto | EntryDetailDto> {
    return this.reviews.correct(actor, shortid, input);
  }

  /** Gives the entry to another account. */
  transfer(actor: Actor, shortid: string, input: TransferInput): Promise<EntryDetailDto> {
    return this.admin.transfer(actor, shortid, input);
  }

  /** Locks or unlocks the entry. */
  lock(actor: Actor, shortid: string, input: LockInput): Promise<EntryDetailDto> {
    return this.admin.lock(actor, shortid, input);
  }

  /** Sets the journal, which decides who reviews the entry. */
  setJournal(actor: Actor, shortid: string, input: SetJournalInput): Promise<EntryDetailDto> {
    return this.admin.setJournal(actor, shortid, input);
  }

  /** Assigns the entry to a reviewer, or to nobody. */
  assign(actor: Actor, shortid: string, input: AssignInput): Promise<EntryDetailDto> {
    return this.admin.assign(actor, shortid, input);
  }

  /** Removes the content for good and leaves a tombstone. Safe to run again after a fault. */
  purge(actor: Actor, shortid: string, input: PurgeInput): Promise<TombstoneDto> {
    return this.admin.purge(actor, shortid, input);
  }
}
