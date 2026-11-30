/**
 * What this folder needs from the entries folder. The method names and shapes match EntryWriter in
 * src/entries. The lead binds these classes to the real services.
 */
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
  reason: string;
}

/** Each method checks `can()` again, writes the trail and queues the alerts. */
export abstract class ReviewWriter {
  abstract publish(
    actor: Actor,
    shortid: string,
    input: { rev: number; note?: string },
  ): Promise<unknown>;
  abstract requestChanges(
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
  abstract withdraw(actor: Actor, shortid: string, input: { reason: string }): Promise<unknown>;
  abstract reinstate(actor: Actor, shortid: string, input: { reason: string }): Promise<unknown>;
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

/** The views the entries folder already builds. Null when there is nothing to show. */
export abstract class ReviewViews {
  abstract workingCopy(actor: Actor, shortid: string): Promise<Record<string, unknown> | null>;
  abstract detail(actor: Actor, shortid: string): Promise<Record<string, unknown> | null>;
}
