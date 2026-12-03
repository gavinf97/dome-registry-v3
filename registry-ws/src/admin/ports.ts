/**
 * What the admin routes need from the entries, accounts and journals folders. The method names and
 * shapes match EntryWriter, AccountsAdminService and the journals services. The lead binds them.
 */
import type { Types } from 'mongoose';
import type { Actor } from '../permissions/permissions';
import type { TrailEvent } from '../review/trail';

export type View = object;

export interface PageOf<T> {
  items: T[];
  total: number;
  skip: number;
  limit: number;
}

/** Each method checks `can()` again, writes the trail and queues the alerts. */
export abstract class AdminEntryWriter {
  abstract lock(
    actor: Actor,
    shortid: string,
    input: { locked: boolean; reason: string },
  ): Promise<View>;
  abstract transfer(
    actor: Actor,
    shortid: string,
    input: { accountId: string; reason: string },
  ): Promise<View>;
  abstract setJournal(
    actor: Actor,
    shortid: string,
    input: { journalId: string | null; reason: string },
  ): Promise<View>;
  abstract assign(
    actor: Actor,
    shortid: string,
    input: { accountId: string | null },
  ): Promise<View>;
  abstract purge(
    actor: Actor,
    shortid: string,
    input: { confirm: string; reason: string },
  ): Promise<View>;
}

/** AccountsAdminService in src/accounts. */
export abstract class AccountsAdmin {
  abstract search(query: {
    q?: string;
    role?: 'admin' | 'curator';
    provider?: string;
    suspended?: boolean;
    sort?: 'name' | 'newest' | 'last_login';
    skip?: number;
    limit?: number;
  }): Promise<PageOf<View>>;
  abstract detail(id: string): Promise<{ account: View; logins: View[] }>;
  abstract setSuspended(
    actor: Actor,
    id: string,
    suspended: boolean,
    reason: string,
  ): Promise<View>;
}

/** MyEntries in src/entries. The caller has checked that the reader may see every entry. */
export abstract class AccountEntries {
  abstract ownedBy(
    accountId: Types.ObjectId,
    query: { skip: number; limit: number },
  ): Promise<PageOf<View>>;
}

/** JournalAdminService in src/journals. */
export abstract class JournalAdmin {
  abstract list(
    actor: Actor,
    query: { q?: string; active?: boolean; skip: number; limit: number },
  ): Promise<View[]>;
  abstract create(
    actor: Actor,
    input: { name: string; issns: string[]; kind: 'journal' | 'preprint' | 'other' },
  ): Promise<View>;
  abstract update(
    actor: Actor,
    id: string,
    input: { active?: boolean; alertMailbox?: string | null },
  ): Promise<View>;
}

/** GrantsService in src/journals. */
export abstract class GrantsAdmin {
  abstract list(actor: Actor, journalId: string): Promise<View[]>;
  abstract listFor(actor: Actor, accountId: string): Promise<View[]>;
  abstract grant(
    actor: Actor,
    journalId: string,
    input: { accountId: string; endsAt?: Date },
  ): Promise<View>;
  abstract revoke(actor: Actor, grantId: string, reason: string): Promise<View | void>;
}

/** The journal request service in src/journals. */
export abstract class JournalRequestsAdmin {
  abstract list(
    actor: Actor,
    query: { state?: 'open' | 'added' | 'declined'; skip: number; limit: number },
  ): Promise<View[]>;
  abstract decide(
    actor: Actor,
    id: string,
    input: { state: 'open' | 'added' | 'declined'; journalId?: string },
  ): Promise<View>;
}

/** ClaimRequestsService in src/accounts. Decision 0009. */
export abstract class ClaimRequestsAdmin {
  abstract list(
    actor: Actor,
    query: { state?: 'open' | 'approved' | 'declined'; skip: number; limit: number },
  ): Promise<View[]>;
  abstract decide(
    actor: Actor,
    id: string,
    input: { state: 'approved' | 'declined'; reason?: string },
  ): Promise<View>;
}

export type AuditItem = TrailEvent & { stream: string; intact: boolean; entry?: string };
