/**
 * The seams between feature folders. A feature depends on these classes and never on another
 * feature's files. The owning folder provides the implementation.
 */
import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { Types } from 'mongoose';
import { Actor } from '../permissions/permissions';
import { Publication } from '../models';

export interface ActorRequest extends Request {
  /** Set by the auth middleware on every request. Null when nobody is signed in. */
  actor?: Actor | null;
}

/** The signed-in person, or null. */
export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor | null =>
    ctx.switchToHttp().getRequest<ActorRequest>().actor ?? null,
);

/** The signed-in person. Answers 401 when nobody is signed in. */
export const RequiredActor = createParamDecorator((_: unknown, ctx: ExecutionContext): Actor => {
  const actor = ctx.switchToHttp().getRequest<ActorRequest>().actor;
  if (!actor) throw new UnauthorizedException('Please sign in.');
  return actor;
});

export interface AuditInput {
  stream: string;
  actor: Actor | null;
  actorRole: 'owner' | 'curator' | 'admin' | 'system';
  action: string;
  revisionId?: Types.ObjectId;
  changedFields?: string[];
  reason?: string;
  scoreBefore?: number;
  scoreAfter?: number;
  detail?: Record<string, unknown>;
  isPublic: boolean;
}

/** Provided by src/audit. Appends to the hash chain of one stream. */
export abstract class AuditLog {
  abstract append(input: AuditInput): Promise<void>;
  abstract read(
    stream: string,
    options: { publicOnly: boolean },
  ): Promise<{ events: import('../models').AuditEvent[]; intact: boolean }>;
}

export type MailTemplate =
  | 'confirm-email'
  | 'submission-received'
  | 'new-submission'
  | 'changes-requested' // Only in old rows.
  | 'returned'
  | 'taken-back'
  | 'approved'
  | 'rejected'
  | 'corrected'
  | 'withdrawn' // Only in old rows.
  | 'flagged'
  | 'removed'
  | 'message'
  | 'grant-given'
  | 'grant-ended'
  | 'waiting-reminder'
  | 'journal-requested'
  | 'account-created';

/** Provided by src/mail. Queues an alert. Never throws for a mail fault. */
export abstract class Alerts {
  /** Sends to an account's confirmed address, following its alert setting. */
  abstract toAccount(
    accountId: Types.ObjectId,
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
  ): Promise<void>;
  /** Sends to the curators and mailbox of a journal, and to the admins. */
  abstract toReviewers(
    journalId: string | null,
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
  ): Promise<void>;
  /** Sends to admins with a confirmed address, and to the mailbox set in config. */
  abstract toAdmins(
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
  ): Promise<void>;
  /** The only message that goes to an address before it is confirmed. */
  abstract confirmation(to: string, link: string, key: string): Promise<void>;
}

export interface Resolved {
  publication: Publication;
  journalId: string | null;
  journalStatus: 'resolved' | 'preprint' | 'unlisted' | 'none';
  openAccess: boolean;
  licence?: string;
  fullText: boolean;
  normalised: { doi?: string; pmid?: string; pmcid?: string };
}

/** Provided by src/resolve. Looks up a DOI, PMID, PMCID or URL. Null when nothing is found. */
export abstract class IdentifierResolver {
  abstract resolve(identifier: string): Promise<Resolved | null>;
  /** Open full text as plain text, or null. */
  abstract fullText(pmcid: string): Promise<string | null>;
  abstract normalise(publication: Partial<Publication>): Resolved['normalised'];
}

/** Provided by src/journals. */
export abstract class JournalDirectory {
  abstract get(id: string): Promise<{ id: string; name: string; active: boolean } | null>;
  abstract names(ids: string[]): Promise<Map<string, string>>;
  /** Journals where this account holds a live grant with a valid signature. */
  abstract grantsFor(accountId: Types.ObjectId): Promise<string[]>;
  abstract curatorsOf(journalId: string): Promise<Types.ObjectId[]>;
  /** Everyone who can review now, with their journals. Only grants that count are in it. */
  abstract curators(): Promise<Map<string, string[]>>;
  abstract alertMailbox(journalId: string): Promise<string | null>;
}

/** Provided by src/accounts. Names follow each person's choice to be shown. */
export abstract class People {
  abstract publicNames(
    ids: (Types.ObjectId | null | undefined)[],
  ): Promise<Map<string, { id: string; name: string; orcid?: string }>>;
  abstract adminIds(): Promise<Types.ObjectId[]>;
  abstract contact(
    id: Types.ObjectId,
  ): Promise<{ email: string; alerts: 'immediate' | 'daily' | 'off' } | null>;
  /** The iD of a direct ORCID login with a valid signature, or null. Decision 0009. */
  abstract verifiedOrcid(accountId: string): Promise<string | null>;
}

/** Provided by src/entries. The admin transfer, with its checks and its trail. */
export abstract class OwnershipTransfer {
  abstract transfer(
    actor: Actor,
    shortid: string,
    input: { accountId: string; reason: string },
  ): Promise<object>;
}
