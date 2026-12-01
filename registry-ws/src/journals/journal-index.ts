import type { Journal } from '../models';
import { journalKey, normaliseIssn, searchText } from './journal-key';
import { SERVER_BY_NLM_ID } from './preprint-servers';
import { usesRegistry } from './registry-journals';

/** One journal as held in memory. The alert mailbox is never loaded here. */
export type ListedJournal = Pick<
  Journal,
  '_id' | 'name' | 'abbreviation' | 'issns' | 'aliases' | 'keys' | 'kind' | 'active'
>;

export interface JournalClues {
  nlmId?: string;
  issns?: string[];
  names?: string[];
}

interface Row {
  journal: ListedJournal;
  /** The name and abbreviation first, then the aliases. */
  texts: string[];
}

const EXACT = 0;
const STARTS = 1;
const WORD_STARTS = 2;
const CONTAINS = 3;
const ALL_WORDS = 4;

/** Every journal, held in memory. Searching compares plain strings, so no pattern is built. */
export class JournalIndex {
  private readonly rows: Row[] = [];
  private readonly byId = new Map<string, ListedJournal>();
  /** Null when more than one journal holds the value. */
  private readonly byIssn = new Map<string, string | null>();
  private readonly byKey = new Map<string, string | null>();

  constructor(journals: Iterable<ListedJournal>) {
    for (const journal of journals) this.add(journal);
  }

  get size(): number {
    return this.rows.length;
  }

  get(id: string): ListedJournal | undefined {
    return this.byId.get(id);
  }

  all(): ListedJournal[] {
    return this.rows.map((r) => r.journal);
  }

  /**
   * NLM id first, then an ISSN held by one journal, then a name held by one journal. Null when
   * nothing matches or when the answer would be a guess.
   */
  match(clues: JournalClues): string | null {
    const nlm = clues.nlmId?.trim();
    if (nlm) {
      const id = SERVER_BY_NLM_ID.get(nlm) ?? nlm;
      if (/^[0-9A-Z]{4,20}$/.test(nlm) && this.byId.has(id)) return id;
    }
    const issns = (clues.issns ?? []).map(normaliseIssn).filter((i) => i !== null);
    const byIssn = this.single(issns.map((i) => this.byIssn.get(i)));
    if (byIssn !== undefined) return byIssn;
    const keys = (clues.names ?? []).map(journalKey).filter(Boolean);
    return this.single(keys.map((k) => this.byKey.get(k))) ?? null;
  }

  /** Best match first. Use of the Registry, then `entries`, break ties. */
  search(query: string, limit: number, entries: ReadonlyMap<string, number>): ListedJournal[] {
    const raw = query.trim().slice(0, 200);
    const text = searchText(raw);
    if (raw && !text) return [];
    const key = journalKey(raw);
    const issn = normaliseIssn(raw);
    const words = text.split(' ').filter(Boolean);
    const found: { row: Row; rank: number }[] = [];
    for (const row of this.rows) {
      const rank =
        issn && row.journal.issns.includes(issn)
          ? EXACT
          : raw === row.journal._id
            ? EXACT
            : this.rank(row, text, key, words);
      if (rank !== null) found.push({ row, rank });
    }
    const count = (row: Row) => entries.get(row.journal._id) ?? 0;
    found.sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(usesRegistry(b.row.journal._id)) - Number(usesRegistry(a.row.journal._id)) ||
        Number(b.row.journal.active) - Number(a.row.journal.active) ||
        count(b.row) - count(a.row) ||
        a.row.journal.name.length - b.row.journal.name.length ||
        (a.row.journal.name < b.row.journal.name ? -1 : 1),
    );
    return found.slice(0, limit).map((f) => f.row.journal);
  }

  private rank(row: Row, text: string, key: string, words: string[]): number | null {
    if (!text) return row.journal.active ? STARTS : null;
    if (row.journal.keys.includes(key)) return EXACT;
    let best: number | null = null;
    for (const own of row.texts) {
      const at = own.indexOf(text);
      if (at === 0) return STARTS;
      if (at > 0)
        best = Math.min(best ?? ALL_WORDS, own.includes(` ${text}`) ? WORD_STARTS : CONTAINS);
      else if (best === null && words.length > 1 && words.every((w) => own.includes(w)))
        best = ALL_WORDS;
    }
    return best;
  }

  private add(journal: ListedJournal): void {
    if (this.byId.has(journal._id)) return;
    this.byId.set(journal._id, journal);
    const names = [journal.name, journal.abbreviation ?? '', ...journal.aliases].filter(Boolean);
    this.rows.push({
      journal,
      texts: [...new Set(names.map(searchText))].filter(Boolean),
    });
    for (const issn of journal.issns) this.claim(this.byIssn, issn, journal._id);
    for (const key of journal.keys) this.claim(this.byKey, key, journal._id);
  }

  private claim(map: Map<string, string | null>, value: string, id: string): void {
    const holder = map.get(value);
    if (holder === undefined) map.set(value, id);
    else if (holder !== id) map.set(value, null);
  }

  /** The one id in the list, null when it is ambiguous, undefined when nothing is known. */
  private single(ids: (string | null | undefined)[]): string | null | undefined {
    const known = new Set(ids.filter((id) => id !== undefined));
    if (known.size === 0) return undefined;
    return known.size === 1 ? [...known][0] : null;
  }
}
