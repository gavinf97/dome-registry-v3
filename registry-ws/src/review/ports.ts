/**
 * What this folder needs from the entries folder. The method names and shapes match EntryWriter and
 * EntryViews there. The lead binds these classes to them with `useExisting`.
 */
import type { Entry, FlagKind, Revision } from '../models';
import type { Actor } from '../permissions/permissions';

export interface PublicationChange {
  title?: string;
  authors?: string;
  year?: string;
  doi?: string;
  pmid?: string;
  pmcid?: string;
  tags?: string[];
}

export interface CorrectionInput {
  rev: number;
  publication?: PublicationChange;
  answers?: { path: string; value: string }[];
  /** Null clears a detail. The writer checks each value against its definition. */
  details?: { path: string; key: string; value: unknown }[];
  reason: string;
}

/** EntryWriter in src/entries. Each method checks `can()` again, writes the trail and queues the alerts. */
export abstract class ReviewActions {
  abstract publish(
    actor: Actor,
    shortid: string,
    input: { rev: number; note?: string },
  ): Promise<unknown>;
  abstract returnToDraft(
    actor: Actor,
    shortid: string,
    input: { rev: number; message: string },
  ): Promise<unknown>;
  abstract reject(
    actor: Actor,
    shortid: string,
    input: { rev: number; message: string },
  ): Promise<unknown>;
  abstract correct(actor: Actor, shortid: string, input: CorrectionInput): Promise<unknown>;
  abstract flag(
    actor: Actor,
    shortid: string,
    input: { kind: FlagKind; reason: string },
  ): Promise<unknown>;
  abstract unflag(actor: Actor, shortid: string, input: { reason: string }): Promise<unknown>;
  abstract remove(actor: Actor, shortid: string, input: { reason: string }): Promise<unknown>;
  abstract restore(actor: Actor, shortid: string, input: { reason: string }): Promise<unknown>;
  abstract hideVersion(
    actor: Actor,
    shortid: string,
    input: { version: number; reason: string },
  ): Promise<unknown>;
  abstract unhideVersion(
    actor: Actor,
    shortid: string,
    input: { version: number; reason: string },
  ): Promise<unknown>;
  abstract restoreVersion(
    actor: Actor,
    shortid: string,
    input: { version: number; reason: string },
  ): Promise<unknown>;
}

/**
 * EntryViews in src/entries. With no open copy, `working` describes the published version and its
 * rev is the version number, which is what a correction of a published version must send.
 */
export abstract class ReviewViews {
  abstract working(entry: Entry, revision: Revision, actor: Actor): Promise<object>;
  abstract detail(entry: Entry, revision: Revision, actor: Actor | null): Promise<object>;
}
