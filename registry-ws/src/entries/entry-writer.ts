/* eslint-disable @typescript-eslint/no-unused-vars -- signatures first, bodies follow */
import { Injectable, NotImplementedException } from '@nestjs/common';
import type { Actor } from '../permissions/permissions';
import type { AnswerInputDto, PublicationInputDto } from './dto/inputs';
import type { EntryDetailDto, TombstoneDto, WorkingCopyDto } from './dto/views';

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
  changeNote?: string;
}
export interface SubmitInput extends RevInput {
  changeNote?: string;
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
  reason: string;
}
export interface ReasonInput {
  reason: string;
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
  /** Starts an entry owned by the actor. The journal comes from the identifier. */
  create(_actor: Actor, _input: CreateInput): Promise<WorkingCopyDto> {
    throw new NotImplementedException();
  }

  /** Opens a working copy of the published version, or returns the open one. */
  openWorking(_actor: Actor, _shortid: string, _input: RevInput): Promise<WorkingCopyDto> {
    throw new NotImplementedException();
  }

  /** Saves named fields. Opens a working copy first when the entry has none. */
  save(_actor: Actor, _shortid: string, _input: SaveInput): Promise<WorkingCopyDto> {
    throw new NotImplementedException();
  }

  /** Sends the working copy to the reviewers. */
  submit(_actor: Actor, _shortid: string, _input: SubmitInput): Promise<WorkingCopyDto> {
    throw new NotImplementedException();
  }

  /** Takes a submitted copy back to draft. */
  unsubmit(_actor: Actor, _shortid: string, _input: RevInput): Promise<WorkingCopyDto> {
    throw new NotImplementedException();
  }

  /** Discards the working copy. An entry that was never published leaves every list. */
  discard(_actor: Actor, _shortid: string, _input: RevInput): Promise<void> {
    throw new NotImplementedException();
  }

  /** Approves the submitted copy and publishes it as the next version. */
  publish(_actor: Actor, _shortid: string, _input: PublishInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Returns the submitted copy to its owner with a message. */
  requestChanges(_actor: Actor, _shortid: string, _input: MessageInput): Promise<WorkingCopyDto> {
    throw new NotImplementedException();
  }

  /** Rejects the submitted copy. The owner may revise it and submit again. */
  reject(_actor: Actor, _shortid: string, _input: MessageInput): Promise<WorkingCopyDto> {
    throw new NotImplementedException();
  }

  /** Marks a published entry as withdrawn. It leaves the lists and keeps its address. */
  withdraw(_actor: Actor, _shortid: string, _input: ReasonInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Undoes a withdrawal. */
  reinstate(_actor: Actor, _shortid: string, _input: ReasonInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** The owner asks the reviewers to withdraw a published entry. */
  requestWithdrawal(_actor: Actor, _shortid: string, _input: ReasonInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Hides one published version from the public. The list still shows that it existed. */
  hideVersion(_actor: Actor, _shortid: string, _input: VersionInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Shows a hidden version again. */
  unhideVersion(_actor: Actor, _shortid: string, _input: VersionInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Makes a submitted working copy from an old version. 409 when a working copy is open. */
  restoreVersion(_actor: Actor, _shortid: string, _input: VersionInput): Promise<WorkingCopyDto> {
    throw new NotImplementedException();
  }

  /**
   * Corrects a submitted copy when there is one, and returns the WorkingCopy. Otherwise publishes a
   * corrected version attributed to the actor, and returns the EntryDetail. For a published version
   * `rev` is its version number.
   */
  correct(
    _actor: Actor,
    _shortid: string,
    _input: CorrectInput,
  ): Promise<WorkingCopyDto | EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Gives the entry to another account. */
  transfer(_actor: Actor, _shortid: string, _input: TransferInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Locks or unlocks the entry. */
  lock(_actor: Actor, _shortid: string, _input: LockInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Sets the journal, which decides who reviews the entry. */
  setJournal(_actor: Actor, _shortid: string, _input: SetJournalInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Assigns the entry to a reviewer, or to nobody. */
  assign(_actor: Actor, _shortid: string, _input: AssignInput): Promise<EntryDetailDto> {
    throw new NotImplementedException();
  }

  /** Removes the content for good and leaves a tombstone. Safe to run again after a fault. */
  purge(_actor: Actor, _shortid: string, _input: PurgeInput): Promise<TombstoneDto> {
    throw new NotImplementedException();
  }
}
