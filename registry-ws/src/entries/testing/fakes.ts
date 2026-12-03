import type { Types } from 'mongoose';
import type { Publication } from '../../models';
import { Alerts, IdentifierResolver, JournalDirectory, MailTemplate, People } from '../../seams';
import type { Resolved } from '../../seams';

export const J1 = { id: '100000001', name: 'Example Journal of Biology', active: true };
export const J2 = { id: '100000002', name: 'Another Example Journal', active: true };

export function found(over: Partial<Resolved> & { doi: string }): Resolved {
  const { doi, ...rest } = over;
  return {
    publication: {
      title: 'A model for examples',
      authors: 'Example A, Sample B',
      journal: 'ex j biol',
      year: '2024',
      doi,
      pmid: '',
      pmcid: '',
      tags: [],
    },
    journalId: J1.id,
    journalStatus: 'resolved',
    openAccess: true,
    fullText: false,
    normalised: { doi },
    ...rest,
  };
}

export class FakeResolver extends IdentifierResolver {
  readonly papers = new Map<string, Resolved>();
  down = false;

  resolve(identifier: string): Promise<Resolved | null> {
    if (this.down) return Promise.reject(new Error('lookup service away'));
    return Promise.resolve(this.papers.get(identifier) ?? null);
  }
  fullText(): Promise<string | null> {
    return Promise.resolve(null);
  }
  normalise(p: Partial<Publication>): Resolved['normalised'] {
    const doi = p.doi?.toLowerCase().replace(/^https:\/\/doi\.org\//, '');
    return {
      ...(doi?.startsWith('10.') ? { doi } : {}),
      ...(p.pmid ? { pmid: p.pmid } : {}),
      ...(p.pmcid ? { pmcid: p.pmcid } : {}),
    };
  }
}

export class FakeJournals extends JournalDirectory {
  readonly list = new Map([J1, J2].map((j) => [j.id, j]));
  readonly grants = new Map<string, string[]>();

  get(id: string): Promise<{ id: string; name: string; active: boolean } | null> {
    return Promise.resolve(this.list.get(id) ?? null);
  }
  names(ids: string[]): Promise<Map<string, string>> {
    return Promise.resolve(new Map(ids.map((id) => [id, this.list.get(id)?.name ?? id])));
  }
  grantsFor(accountId: Types.ObjectId): Promise<string[]> {
    return Promise.resolve(this.grants.get(String(accountId)) ?? []);
  }
  curatorsOf(): Promise<Types.ObjectId[]> {
    return Promise.resolve([]);
  }
  curators(): Promise<Map<string, string[]>> {
    return Promise.resolve(this.grants);
  }
  alertMailbox(): Promise<string | null> {
    return Promise.resolve(null);
  }
}

export class FakePeople extends People {
  readonly shown = new Map<string, { name: string; orcid?: string }>();
  /** Account id to the iD of a direct ORCID login. */
  readonly verified = new Map<string, string>();
  admins: Types.ObjectId[] = [];

  publicNames(
    ids: (Types.ObjectId | null | undefined)[],
  ): Promise<Map<string, { id: string; name: string; orcid?: string }>> {
    const known = ids.flatMap((id) => (id ? [String(id)] : []));
    return Promise.resolve(
      new Map(
        known.map((id) => [id, { id, ...(this.shown.get(id) ?? { name: 'A registered user' }) }]),
      ),
    );
  }
  adminIds(): Promise<Types.ObjectId[]> {
    return Promise.resolve(this.admins);
  }
  contact(): Promise<null> {
    return Promise.resolve(null);
  }
  verifiedOrcid(accountId: string): Promise<string | null> {
    return Promise.resolve(this.verified.get(accountId) ?? null);
  }
}

export class FakeAlerts extends Alerts {
  sent: {
    to: string;
    template: MailTemplate;
    data: Record<string, string>;
    key: string;
  }[] = [];

  toAccount(
    id: Types.ObjectId,
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
  ): Promise<void> {
    this.sent.push({ to: String(id), template, data, key });
    return Promise.resolve();
  }
  toReviewers(
    journalId: string | null,
    template: MailTemplate,
    data: Record<string, string>,
    key: string,
  ): Promise<void> {
    this.sent.push({ to: `reviewers:${journalId ?? 'none'}`, template, data, key });
    return Promise.resolve();
  }
  toAdmins(template: MailTemplate, data: Record<string, string>, key: string): Promise<void> {
    this.sent.push({ to: 'admins', template, data, key });
    return Promise.resolve();
  }
  confirmation(): Promise<void> {
    return Promise.resolve();
  }
}
