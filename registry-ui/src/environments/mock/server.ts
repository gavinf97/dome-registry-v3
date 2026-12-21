import { HttpErrorResponse, HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, delay, of, throwError } from 'rxjs';
import {
  Can,
  CopilotEvent,
  DetailPatch,
  Details,
  DetailsSchema,
  EntryDetail,
  EntrySummary,
  FieldChange,
  Flag,
  PublicStatus,
  QueueItem,
  TrailEvent,
  WorkingCopy,
  WorkingPatch,
} from '../../app/core/api/types';
import detailsSchema from '../../../../schema/details/v0.1.0/details.json';
import { asText, detailId, detailOf, parseDetail, yesNoLabel } from '../../app/core/dome/details';
import { DOME_FIELDS, DOME_SECTIONS, contentValue } from '../../app/core/dome/fields';
import {
  MockEntry,
  MockWorking,
  accounts,
  adminAccounts,
  emptyContent,
  entries,
  grants,
  claimRequests,
  journalRequests,
  journals,
  myClaimRequests,
  people,
  scoreOf,
  tokens,
  unreportedOf,
  workings,
} from './data';
import { persona, setPersona, wait } from './persona';
import { ALL_DETAILS, RUN_REVIEWS, RUN_WARNINGS, answersOf, cancelRun, current, detailsOf, latestRun, proofOf, startRun, stateOf } from './runs';

type Handler = (request: HttpRequest<unknown>, match: string[], query: URLSearchParams) => unknown;

class Fail extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const me = () => accounts[persona()] ?? null;
const clone = <T>(value: T): T => structuredClone(value);

function page<T>(items: T[], query: URLSearchParams, fallback = 20) {
  const skip = Number(query.get('skip') ?? 0);
  const limit = Number(query.get('limit') ?? fallback);
  return { items: items.slice(skip, skip + limit), total: items.length, skip, limit };
}

function summary(e: EntryDetail): EntrySummary {
  const { id, title, authors, journal, journalRef, year, doi, score, isAiGenerated, authorship, flag, doiUrl, publishedAt, updatedAt, version } = e;
  return { id, title, authors, journal, journalRef, year, doi, score, isAiGenerated, authorship, ...(flag ? { flag } : {}), ...(doiUrl ? { doiUrl } : {}), publishedAt, updatedAt, version };
}

const split = (list: EntryDetail[]) => ({ ai: list.filter((d) => d.authorship === 'ai').length, human: list.filter((d) => d.authorship === 'human').length });

function canFor(ownerId: string | null, journalId: string | undefined): Can {
  const account = me();
  const owns = !!account && ownerId === account.id;
  const admin = !!account?.isAdmin;
  const curates = !!account && !!journalId && account.curatorOf.some((j) => j.id === journalId);
  const review = admin || (curates && !owns);
  return {
    'entry.edit': owns || admin,
    'entry.submit': owns || admin,
    'entry.deleteDraft': owns || admin,
    'entry.approve': review,
    'entry.reject': review,
    'entry.correct': review,
    'entry.return': admin || curates,
    'entry.note': admin || curates,
    'entry.flag': admin || curates,
    'entry.remove': admin,
    'entry.requestRemoval': owns,
    'version.hide': admin || curates,
    'version.restore': admin || curates,
    'entry.lock': admin,
    'entry.transfer': admin,
    'entry.setJournal': admin,
    'entry.assign': admin,
    'entry.purge': admin,
  };
}

function findEntry(id: string): MockEntry {
  const found = entries.find((e) => e.detail.id === id);
  if (!found) throw new Fail(404, `No published entry has the id ${id}.`);
  return found;
}

function findWorking(id: string): MockWorking {
  const found = workings.find((w) => w.copy.id === id);
  if (found) return found;
  const entry = entries.find((e) => e.detail.id === id);
  if (!entry) throw new Fail(404, `You have no draft with the id ${id}.`);
  const d = entry.detail;
  return {
    ownerId: entry.ownerId ?? '',
    submitter: d.owner ?? people.lena,
    updatedAt: d.updatedAt,
    notes: [],
    copy: {
      id: d.id, rev: 1, state: 'published', publication: clone(d.publication), content: clone(d.content), details: clone(d.details), detailsVersion: d.detailsVersion, provenance: clone(d.provenance), score: d.score,
      changeNote: '', journalRef: d.journalRef, journalSource: 'identifier', duplicates: [], publishedVersion: d.version, problems: [], can: {}, messages: [],
    },
  };
}

function workingView(w: MockWorking): WorkingCopy {
  const copy = clone(w.copy);
  copy.can = canFor(w.ownerId, copy.journalRef?.id);
  copy.problems = copy.publication.title ? [] : [{ path: 'publication/title', message: 'Give the title of the paper.' }];
  return copy;
}

function need(): void {
  if (!me()) throw new Fail(401, 'You need to sign in to do that.');
}

function needAdmin(): void {
  need();
  if (!me()!.isAdmin) throw new Fail(403, 'Only DOME admins can open this page.');
}

function at(v: number, entry: MockEntry): EntryDetail {
  const d = clone(entry.detail);
  const version = d.versions.find((x) => x.version === v);
  if (!version) throw new Fail(404, `Entry ${d.id} has no version ${v}.`);
  if (version.hidden) throw new Fail(410, `Version ${v} of this entry is hidden.`, { hiddenReason: version.hiddenReason });
  d.content = clone(entry.contents.get(v)!);
  d.unreported = unreportedOf(d.content);
  // Earlier versions had fewer details.
  if (v < entry.detail.version) d.details = Object.fromEntries(Object.entries(d.details).slice(0, v));
  d.score = version.score;
  d.version = v;
  d.publishedAt = version.publishedAt;
  d.can = canFor(entry.ownerId, d.journalRef?.id);
  return d;
}

type Compared = Pick<EntryDetail, 'content' | 'details'>;

const detailText = (id: string, details: Details | undefined): string => {
  const value = detailOf(details, id);
  const text = asText(value);
  return ALL_DETAILS.find((d) => d.id === id)?.type === 'yes_no' ? yesNoLabel(text) : text;
};

function diff(before: Compared | undefined, after: Compared): FieldChange[] {
  const answers = DOME_FIELDS.map((f) => ({
    path: f.path,
    before: contentValue(before?.content, f.path),
    after: contentValue(after.content, f.path),
  }));
  const details = ALL_DETAILS.map(({ id }) => ({
    path: id,
    before: detailText(id, before?.details),
    after: detailText(id, after.details),
  })).filter((d) => d.before || d.after);
  return [...answers, ...details].map((row) => ({ ...row, changed: row.before !== row.after }));
}

/** The rules of registry-ws for details, close enough for the example. */
function saveDetails(w: MockWorking, patches: DetailPatch[], curator = false): void {
  const problems = [];
  for (const d of patches) {
    const id = detailId(d.path, d.key);
    const slot = ALL_DETAILS.find((x) => x.id === id);
    if (!slot) { problems.push({ path: id, message: 'There is no detail with this name.' }); continue; }
    const read = parseDetail(slot.type, asText(d.value), (detailsSchema as DetailsSchema).types);
    if (read.problems.length) problems.push({ path: id, message: read.problems[0].text });
  }
  if (problems.length) throw new Fail(400, 'Some details could not be saved.', { problems });
  for (const d of patches) {
    const id = detailId(d.path, d.key);
    const group = (w.copy.details[d.path] ??= {});
    // An address is kept in its standard form.
    const value = Array.isArray(d.value) ? d.value.map((x) => (/^https?:/.test(x) ? new URL(x).href : x)) : d.value;
    const previous = w.copy.provenance[id];
    const drafted = previous && ['copilot', 'agent_skill'].includes(previous.source);
    const same = asText(value) === asText(group[d.key]);
    if (same) { if (drafted && d.accepted !== undefined) previous.accepted = d.accepted; continue; }
    if (value === null) { delete group[d.key]; delete w.copy.provenance[id]; continue; }
    group[d.key] = value;
    if (curator) w.copy.provenance[id] = { source: 'curator', accepted: true };
    else if (d.source === 'copilot' && (!drafted || (d.runId && d.runId !== previous.runId)))
      w.copy.provenance[id] = { source: 'copilot', accepted: d.accepted ?? false, model: 'deepseek-flash', promptVersion: 'large@1.0.0', runId: d.runId, ...(d.quote ? { quote: d.quote, page: d.page, quoteVerified: true } : {}) };
    else if (drafted) w.copy.provenance[id] = { ...previous, edited: true, accepted: d.accepted ?? false };
    else w.copy.provenance[id] = { source: 'manual', accepted: true };
  }
}

function queueItems(): QueueItem[] {
  const account = me();
  return workings
    .filter((w) => account?.isAdmin || account?.curatorOf.some((j) => j.id === w.copy.journalRef?.id))
    .map((w) => ({
      id: w.copy.id,
      title: w.copy.publication.title,
      authors: w.copy.publication.authors,
      journal: w.copy.publication.journal,
      journalRef: w.copy.journalRef,
      year: w.copy.publication.year,
      doi: w.copy.publication.doi,
      score: w.copy.score,
      isAiGenerated: Object.values(w.copy.provenance).some((a) => a.source === 'copilot'),
      publishedAt: null,
      updatedAt: w.updatedAt,
      version: w.copy.publishedVersion ?? 0,
      status: w.copy.state as PublicStatus,
      submittedAt: w.submittedAt ?? null,
      waitingDays: w.copy.state === 'submitted' ? Math.max(0, Math.floor((Date.parse('2026-11-30T12:00:00Z') - Date.parse(w.submittedAt ?? w.updatedAt)) / 86_400_000)) : 0,
      submitter: w.submitter,
      assignedTo: w.assignedTo,
      duplicates: w.copy.duplicates.length,
      duplicateOf: w.copy.duplicates.map((d) => ({ id: d.id })),
      possibleDuplicate: w.copy.state === 'submitted' && w.copy.duplicates.length > 0,
      ...(w.copy.state === 'submitted' && w.copy.duplicates.length > 0 ? { submitterIsAuthor: false } : {}),
      aiAnswers: Object.values(w.copy.provenance).filter((a) => a.source === 'copilot').length,
      removalRequested: w.withdrawalRequested,
    }));
}

function touch(w: MockWorking): void {
  w.copy.rev++;
  w.updatedAt = new Date().toISOString();
  if (!workings.includes(w)) workings.push(w);
}

function checkRev(w: MockWorking, rev: number): void {
  if (rev !== w.copy.rev) {
    throw new Fail(409, 'Someone else saved this entry. Your text is still on the page.', {
      current: { rev: w.copy.rev, updatedAt: w.updatedAt, updatedByName: people.ines.name },
    });
  }
}

const body = <T>(request: HttpRequest<unknown>) => request.body as T;

/** As the Copilot service lists them. */
const COPILOT_MODES = [
  { id: 'large', label: 'Large model', version: '1.0.0' },
  { id: 'small', label: 'Small model', version: '1.0.0' },
  { id: 'short-context', label: 'Short context', version: '1.0.0' },
  { id: 'details', label: 'Paper details', version: '1.0.0' },
];

/** The prompts a made-up run reports, from the mode it was sent with. */
const promptVersionOf = (form: FormData, task: string): string => {
  const id = task === 'details' ? 'details' : form.get('mode') === 'small' ? 'small' : form.get('choice') === 'ai4eosc' ? 'short-context' : 'large';
  return `${id}@1.0.0`;
};

const routes: [string, RegExp, Handler][] = [
  // Public
  ['GET', /^\/api\/entries$/, (_r, _m, q) => {
    const text = (q.get('q') ?? '').toLowerCase();
    let list = entries.map((e) => e.detail).filter((d) => d.status === 'published');
    // A short form of the search in the API: the title first, then the other details, then the answers.
    const rank = (d: EntryDetail) => {
      const holds = (where: string) => text.split(/\s+/).every((word) => where.toLowerCase().includes(word));
      const details = `${d.title} ${d.authors} ${d.journal} ${d.doi}`;
      return holds(d.title) ? 1 : holds(details) ? 2 : holds(`${details} ${JSON.stringify(d.content)}`) ? 3 : 0;
    };
    const matches = (d: EntryDetail) => !text || rank(d) > 0;
    const allYears = list.map((d) => d.year).sort();
    const inYears = (d: EntryDetail) => d.year >= (q.get('yearFrom') ?? '') && d.year <= (q.get('yearTo') ?? '9999');
    const inKind = (d: EntryDetail) => !q.get('authorship') || d.authorship === q.get('authorship');
    list = list.filter(matches);
    const facets = {
      journals: journals
        .map((j) => ({ id: j.id, name: j.name, count: list.filter((d) => d.journalRef?.id === j.id).length }))
        .filter((j) => j.count)
        .sort((a, b) => b.count - a.count),
      years: [...new Set(list.map((d) => d.year))].sort().reverse().map((year) => ({ year, count: list.filter((d) => d.year === year && inKind(d)).length })).filter((y) => y.count),
      authorship: Object.fromEntries(['ai', 'human'].map((a) => [a, list.filter((d) => d.authorship === a && inYears(d)).length])),
      yearRange: { from: allYears[0], to: allYears[allYears.length - 1] },
    };
    if (q.get('journal')) list = list.filter((d) => d.journalRef?.id === q.get('journal'));
    list = list.filter((d) => inYears(d) && inKind(d));
    const sort = q.get('sort') ?? (text ? 'relevance' : 'newest');
    list.sort((a, b) =>
      (sort === 'relevance' && rank(a) - rank(b)) ||
      sort === 'score_high' ? b.score.total - a.score.total : sort === 'score_low' ? a.score.total - b.score.total : sort === 'title' ? a.title.localeCompare(b.title) : sort === 'oldest' ? (a.publishedAt ?? '').localeCompare(b.publishedAt ?? '') : (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''),
    );
    const items = list.map((d) => ({ ...summary(d), ...(text && rank(d) === 3 ? { matchedIn: 'answers' as const } : {}) }));
    return { ...page(items, q), facets, ...(text === 'svm' ? { search: { also: ['support vector machine', 'SVC', 'SVR'] } } : {}) };
  }],
  ['GET', /^\/api\/entries\/([^/]+)$/, (_r, [, id]) => {
    if (id === 'removed000') throw new Fail(410, 'This entry was removed.', { tombstone: { id, removed: { at: '2026-08-19T00:00:00Z', reason: 'Removed at the request of a person named in it.', role: 'admin' } } });
    const gone = entries.find((e) => e.detail.id === id && e.detail.status === 'removed');
    if (gone && !canFor(gone.ownerId, gone.detail.journalRef?.id)['entry.edit'])
      throw new Fail(410, 'This entry was removed.', { tombstone: { id, publication: gone.detail.publication, removed: { at: '2026-09-02T08:00:00Z', reason: 'The authors found an error in the test set and are preparing a corrected paper.', role: 'admin', by: people.lena } } });
    // The author and the reviewers may also open an entry that has no published version.
    const w = workings.find((x) => x.copy.id === id && !x.copy.publishedVersion);
    if (w && canFor(w.ownerId, w.copy.journalRef?.id)['entry.edit']) {
      const { publication, content, provenance, score, journalRef } = clone(w.copy);
      const { title, authors, journal, year, doi } = publication;
      return {
        id, title, authors, journal, journalRef, year, doi, score, isAiGenerated: true, authorship: 'ai', publishedAt: null, updatedAt: w.updatedAt, version: 0,
        status: w.copy.state, publication, content, unreported: unreportedOf(content), details: w.copy.details, detailsVersion: w.copy.detailsVersion, provenance, versions: [], schemaVersion: '1.0.0', importedFromV1: false,
        owner: w.submitter ?? undefined, can: canFor(w.ownerId, journalRef?.id),
      } as EntryDetail;
    }
    const entry = findEntry(id);
    const d = clone(entry.detail);
    d.can = canFor(entry.ownerId, d.journalRef?.id);
    return d;
  }],
  ['GET', /^\/api\/entries\/([^/]+)\/versions\/(\d+)$/, (_r, [, id, n]) => at(Number(n), findEntry(id))],
  ['GET', /^\/api\/entries\/([^/]+)\/compare$/, (_r, [, id], q) => {
    const entry = findEntry(id);
    const from = at(Number(q.get('from')), entry);
    const to = at(Number(q.get('to')), entry);
    const v = (n: number) => entry.detail.versions.find((x) => x.version === n)!;
    return { from: v(from.version), to: v(to.version), fields: diff(from, to) };
  }],
  ['GET', /^\/api\/entries\/([^/]+)\/trail$/, (_r, [, id]) => ({ events: entries.find((e) => e.detail.id === id)?.trail ?? [], intact: true })],
  ['GET', /^\/api\/entries\/([^/]+)\/observatory$/, () => ({ paper: {
    url: 'https://observatory.dome-ml.org/record/00000000-0000-4000-8000-000000000000', classification: 'positive', domain: 'Biology',
    fields: ['Structural biology'], topics: [], learning: ['supervised'], modelFamilies: ['deep learning'], modelTypes: ['convolutional neural network'], modelUse: ['trained in this study'],
  } })],
  ['GET', /^\/api\/details\/schema$/, () => detailsSchema],
  ['GET', /^\/api\/entries\/([^/]+)\/details.json$/, (_r, [, id]) => {
    const { detail } = findEntry(id);
    return { entry: id, version: detail.version, detailsVersion: detail.detailsVersion, details: detail.details };
  }],
  ['GET', /^\/api\/stats$/, () => {
    const list = entries.map((e) => e.detail).filter((d) => d.status === 'published');
    const years = list.map((d) => Number(d.year));
    const span = Array.from({ length: Math.max(...years) - Math.min(...years) + 1 }, (_, i) => String(Math.min(...years) + i));
    return {
      entries: list.length,
      journals: journals.filter((j) => j.entries).length,
      byYear: span.map((year) => ({ year, count: list.filter((d) => d.year === year).length })),
      byScore: Array.from({ length: 22 }, (_, score) => ({ score, count: list.filter((d) => d.score.total === score).length })),
      bySection: DOME_SECTIONS.map((s) => ({
        section: s.key,
        meanDone: list.reduce((n, d) => n + d.score.sections[s.key].done, 0) / list.length,
        fields: s.fields.map((f) => ({
          field: f.key,
          reportedShare: list.filter((d) => scoreOf({ ...emptyContent(), [s.key]: { ...emptyContent()[s.key], [f.key]: d.content[s.key][f.key] } }).total === 1).length / list.length,
        })),
      })),
      meanScore: list.reduce((n, d) => n + d.score.total, 0) / list.length,
      authorship: split(list),
      authorshipByYear: [...new Set(list.map((d) => d.year))].sort().map((year) => ({ year, ...split(list.filter((d) => d.year === year)) })),
      meanByYear: [...new Set(list.map((d) => d.year))].sort().map((year) => {
        const of = list.filter((d) => d.year === year);
        return { year, entries: of.length, mean: of.reduce((n, d) => n + d.score.total, 0) / of.length };
      }),
      topJournals: journals.map((j) => {
        const of = list.filter((d) => d.journalRef?.id === j.id);
        return { id: j.id, name: j.name, entries: of.length, meanScore: of.reduce((n, d) => n + d.score.total, 0) / Math.max(1, of.length), usesRegistry: j.usesRegistry };
      }).filter((j) => j.entries).sort((a, b) => b.entries - a.entries),
      generated: '2026-11-30T06:00:00Z',
    };
  }],
  ['GET', /^\/api\/journals\/([^/]+)\/stats$/, (_r, [, id]) => {
    const list = entries.map((e) => e.detail).filter((d) => d.status === 'published' && d.journalRef?.id === id);
    if (!journals.some((j) => j.id === id)) throw new Fail(404, 'There is no such journal.');
    return {
      entries: list.length,
      meanScore: list.reduce((n, d) => n + d.score.total, 0) / Math.max(1, list.length),
      authorship: split(list),
      byYear: [...new Set(list.map((d) => d.year))].sort().map((year) => ({ year, ...split(list.filter((d) => d.year === year)) })),
      bySection: DOME_SECTIONS.map((s) => ({
        section: s.key,
        meanDone: list.reduce((n, d) => n + d.score.sections[s.key].done, 0) / Math.max(1, list.length),
        fields: s.fields.map((f) => ({
          field: f.key,
          reportedShare: list.filter((d) => scoreOf({ ...emptyContent(), [s.key]: { ...emptyContent()[s.key], [f.key]: d.content[s.key][f.key] } }).total === 1).length / Math.max(1, list.length),
        })),
      })),
      generated: '2026-11-30T06:00:00Z',
    };
  }],
  ['GET', /^\/api\/journals$/, (_r, _m, q) => {
    const text = (q.get('q') ?? '').toLowerCase();
    return journals
      .filter((j) => !text || j.name.toLowerCase().includes(text) || j.issns.some((i) => i.toLowerCase().includes(text)))
      .sort((a, b) => Number(b.usesRegistry) - Number(a.usesRegistry) || b.entries - a.entries)
      .slice(Number(q.get('skip') ?? 0), Number(q.get('skip') ?? 0) + Number(q.get('limit') ?? 20));
  }],
  ['GET', /^\/api\/journals\/([^/]+)$/, (_r, [, id]) => {
    const j = journals.find((x) => x.id === id);
    if (!j) throw new Fail(404, 'There is no journal with this id.');
    return clone(j);
  }],

  // Account
  ['GET', /^\/api\/auth\/providers$/, () => [{ id: 'orcid', label: 'ORCID' }, { id: 'lslogin', label: 'LS Login' }, { id: 'keycloak', label: 'Local test login' }]],
  ['GET', /^\/api\/auth\/me$/, () => ({ account: clone(me()), csrfToken: me() ? 'example-token' : '' })],
  ['POST', /^\/api\/auth\/logout$/, () => { setPersona('visitor'); return null; }],
  ['PATCH', /^\/api\/account$/, (r) => {
    need();
    const patch = body<Record<string, unknown>>(r);
    Object.assign(me()!, patch);
    if ('email' in patch) me()!.emailConfirmed = false;
    return clone(me());
  }],
  ['POST', /^\/api\/account\/confirm-email$/, (r) => {
    if (body<{ token: string }>(r).token === 'expired') throw new Fail(400, 'This link was used or has expired, so save your email address again to get a new one.');
    return null;
  }],
  ['GET', /^\/api\/account\/claims$/, () => {
    if (persona() !== 'author') return [];
    const { id, title, authors, journal, year, doi } = findEntry('c2t9ph1vwa').detail;
    return [{ id, title, authors, journal, year, doi, published: true }];
  }],
  ['POST', /^\/api\/account\/claims$/, (r) => ({ claimed: body<{ ids: string[] }>(r).ids, refused: [] })],
  ['GET', /^\/api\/account\/claims\/requests$/, () => (persona() === 'author' ? clone(myClaimRequests) : [])],
  ['POST', /^\/api\/account\/claims\/requests$/, (r) => {
    need();
    const { entryId } = body<{ entryId: string }>(r);
    if (myClaimRequests.some((x) => x.entry.id === entryId && x.state === 'open')) throw new Fail(409, 'You already asked to take over this entry, and an admin will answer.');
    const found = findEntry(entryId).detail;
    myClaimRequests.unshift({ id: `cr${Date.now()}`, entry: { id: found.id, title: found.title }, state: 'open', createdAt: new Date().toISOString() });
    return clone(myClaimRequests[0]);
  }],
  ['GET', /^\/api\/account\/tokens$/, () => clone(tokens)],
  ['POST', /^\/api\/account\/tokens$/, (r) => {
    const { name, days } = body<{ name: string; days: number }>(r);
    tokens.push({ id: `t${Date.now()}`, name, expiresAt: new Date(Date.now() + days * 86_400_000).toISOString(), lastUsedAt: null as unknown as string });
    return { ...tokens.at(-1), token: 'dome_example_4hTq9vWc2LmZx7Rk' };
  }],
  ['DELETE', /^\/api\/account\/tokens\/(.+)$/, (_r, [, id]) => { tokens.splice(tokens.findIndex((t) => t.id === id), 1); return null; }],
  ['DELETE', /^\/api\/account$/, () => { setPersona('visitor'); return null; }],

  // Writing
  ['POST', /^\/api\/resolve$/, (r) => {
    need();
    const id = body<{ identifier: string }>(r).identifier;
    if (/nothing/.test(id)) throw new Fail(404, 'We found no paper with this identifier, so check it or give the title instead.');
    const unlisted = /unlisted/.test(id);
    const preprint = /preprint/.test(id);
    return {
      publication: {
        title: 'TideNet: predicting harmful algal blooms from coastal sensor arrays', authors: 'Lindqvist M, Stenmark J, Iwu C',
        journal: unlisted ? 'Invented Conference on Machine Learning for Oceans' : preprint ? 'exampleRxiv' : journals[0].name,
        year: '2026', doi: id.startsWith('10.') ? id : '10.5555/example.4410', pmid: '90004410', pmcid: '', tags: [],
      },
      journalRef: unlisted || preprint ? undefined : { id: journals[0].id, name: journals[0].name },
      journalStatus: unlisted ? 'unlisted' : preprint ? 'preprint' : 'resolved',
      openAccess: !unlisted, licence: unlisted ? undefined : 'CC BY 4.0', fullText: !unlisted,
      duplicates: /duplicate/.test(id)
        ? [
            { id: 'kq7m2xd0aa', title: entries[0].detail.title, relation: 'other' },
            { id: 'c2t9ph1vwa', title: findEntry('c2t9ph1vwa').detail.title, relation: 'claimable' },
          ]
        : [],
    };
  }],
  ['POST', /^\/api\/entries$/, (r) => {
    need();
    const b = body<{ identifier?: string; publication?: { title?: string } }>(r);
    const w: MockWorking = {
      ownerId: me()!.id, submitter: { id: me()!.id, name: me()!.name }, updatedAt: new Date().toISOString(), notes: [],
      copy: {
        id: `new${workings.length}draft`, rev: 1, state: 'draft',
        publication: b.identifier
          ? { title: 'TideNet: predicting harmful algal blooms from coastal sensor arrays', authors: 'Lindqvist M, Stenmark J, Iwu C', journal: journals[0].name, year: '2026', doi: b.identifier, pmid: '90004410', pmcid: '', tags: [] }
          : { title: b.publication?.title ?? '', authors: '', journal: '', year: '', doi: '', pmid: '', pmcid: '', tags: [] },
        content: emptyContent(), details: {}, detailsVersion: '0.1.0', provenance: {}, score: scoreOf(emptyContent()), changeNote: '',
        journalRef: b.identifier ? { id: journals[0].id, name: journals[0].name } : undefined,
        journalSource: 'identifier', problems: [], can: {}, messages: [],
        duplicates: /duplicate/.test(b.identifier ?? '')
          ? [
              { id: 'kq7m2xd0aa', title: entries[0].detail.title, relation: 'other' },
              { id: 'c2t9ph1vwa', title: findEntry('c2t9ph1vwa').detail.title, relation: 'claimable' },
            ]
          : [],
      },
    };
    workings.push(w);
    return workingView(w);
  }],
  ['GET', /^\/api\/my\/entries$/, (_r, _m, q) => {
    need();
    const mine = workings.filter((w) => w.ownerId === me()!.id);
    const open = mine.map((w) => ({
      id: w.copy.id, title: w.copy.publication.title, authors: w.copy.publication.authors, journal: w.copy.publication.journal, journalRef: w.copy.journalRef,
      year: w.copy.publication.year, doi: w.copy.publication.doi, score: w.copy.score, isAiGenerated: true, authorship: 'ai', publishedAt: null, updatedAt: w.updatedAt,
      version: w.copy.publishedVersion ?? 0, status: w.copy.state, rev: w.copy.rev, owned: true,
    }));
    const done = entries
      .filter((e) => e.ownerId === me()!.id && !mine.some((w) => w.copy.id === e.detail.id))
      .map((e) => ({ ...summary(e.detail), status: e.detail.status, rev: 1, owned: true }));
    const all = [...open, ...done].filter((e) => !q.get('state') || e.status === q.get('state'));
    return page(all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), q);
  }],
  ['GET', /^\/api\/entries\/([^/]+)\/working$/, (_r, [, id]) => { need(); return workingView(findWorking(id)); }],
  ['PATCH', /^\/api\/entries\/([^/]+)\/working$/, (r, [, id]) => {
    need();
    const w = findWorking(id);
    const patch = body<WorkingPatch>(r);
    checkRev(w, patch.rev);
    const tidy = (text: string) => text.replace(/\r\n?/g, '\n').trim();
    if (patch.publication?.year && !/^\d{4}$/.test(patch.publication.year)) throw new Fail(400, 'The year must have four digits.');
    for (const [key, value] of Object.entries(patch.publication ?? {}))
      if (typeof value === 'string') (w.copy.publication as unknown as Record<string, string>)[key] = tidy(value);
    // The rules of registry-ws/src/entries/answers.ts, for an owner.
    for (const a of patch.answers ?? []) {
      const [s, k] = a.path.split('/');
      const section = w.copy.content[s as 'dataset'];
      const value = tidy(a.value);
      const previous = w.copy.provenance[a.path];
      const drafted = previous && ['copilot', 'agent_skill'].includes(previous.source);
      if (value === section[k]) {
        if (drafted && a.accepted !== undefined) previous.accepted = a.accepted;
        continue;
      }
      section[k] = value;
      if (!value) delete w.copy.provenance[a.path];
      else if (a.source === 'copilot' && (!drafted || (a.runId && a.runId !== previous.runId))) {
        const proven = a.proof === proofOf(a.path, a.value, a.quote ?? null, a.page ?? null);
        w.copy.provenance[a.path] = {
          source: 'copilot', accepted: a.accepted ?? false, model: 'deepseek-flash', promptVersion: 'large@1.0.0', runId: a.runId,
          ...(proven ? (a.quote ? { quote: a.quote, page: a.page, quoteVerified: true } : {}) : { edited: true }),
        };
      } else if (drafted) w.copy.provenance[a.path] = { ...previous, edited: true, accepted: a.source ? (a.accepted ?? false) : true };
      else w.copy.provenance[a.path] = { source: 'manual', accepted: true };
    }
    saveDetails(w, patch.details ?? []);
    if (patch.changeNote !== undefined) w.copy.changeNote = tidy(patch.changeNote);
    if (w.copy.state !== 'submitted') w.copy.state = 'draft';
    w.copy.score = scoreOf(w.copy.content);
    touch(w);
    return workingView(w);
  }],
  ['POST', /^\/api\/entries\/([^/]+)\/submit$/, (r, [, id]) => {
    const w = findWorking(id);
    const b = body<{ rev: number; changeNote: string }>(r);
    checkRev(w, b.rev);
    const problems = [];
    if (w.copy.publishedVersion && !b.changeNote) problems.push({ path: 'changeNote', message: 'Say what changed in this version.' });
    if (!w.copy.score.total) problems.push({ path: 'content', message: 'Answer at least one question.' });
    if (problems.length) throw new Fail(422, 'Fix the points listed before you send this entry.', { problems });
    w.copy.state = 'submitted';
    w.copy.changeNote = b.changeNote;
    w.submittedAt = new Date().toISOString();
    touch(w);
    return workingView(w);
  }],
  ['POST', /^\/api\/entries\/([^/]+)\/unsubmit$/, (_r, [, id]) => { const w = findWorking(id); w.copy.state = 'draft'; w.submittedAt = undefined; touch(w); return workingView(w); }],
  ['DELETE', /^\/api\/entries\/([^/]+)\/working$/, (_r, [, id]) => { workings.splice(workings.findIndex((w) => w.copy.id === id), 1); return null; }],
  ['POST', /^\/api\/entries\/([^/]+)\/removal-request$/, () => null],
  ['POST', /^\/api\/journal-requests$/, () => null],

  // Review
  ['GET', /^\/api\/queue$/, (_r, _m, q) => {
    need();
    if (!me()!.isAdmin && !me()!.curatorOf.length) throw new Fail(403, 'The review queue is for curators and DOME admins.');
    let items = queueItems();
    const text = (q.get('q') ?? '').toLowerCase();
    if (text) items = items.filter((i) => i.title.toLowerCase().includes(text));
    if (q.get('journal')) items = items.filter((i) => (i.journalRef?.id ?? 'none') === q.get('journal'));
    if (q.get('assigned') === 'me') items = items.filter((i) => i.assignedTo?.id === me()!.id);
    if (q.get('assigned') === 'none') items = items.filter((i) => !i.assignedTo);
    if (q.get('duplicate') === 'true') items = items.filter((i) => i.duplicates);
    if (q.get('ai')) items = items.filter((i) => String(i.aiAnswers > 0) === q.get('ai'));
    const counts: Record<string, number> = { removal_requested: items.filter((i) => i.removalRequested).length };
    for (const i of items) counts[i.status] = (counts[i.status] ?? 0) + 1;
    const state = q.get('state') ?? 'waiting';
    items = items.filter((i) =>
      state === 'all' ? true
      : state === 'waiting' ? i.status === 'submitted' || !!i.removalRequested
      : state === 'removal_requested' ? !!i.removalRequested
      : i.status === state,
    );
    items.sort((a, b) => (q.get('sort') === 'title' ? a.title.localeCompare(b.title) : q.get('sort') === 'newest' ? a.waitingDays - b.waitingDays : b.waitingDays - a.waitingDays));
    return { ...page(items, q), counts };
  }],
  ['GET', /^\/api\/reviewing\/([^/]+)$/, (_r, [, id]) => {
    need();
    const w = findWorking(id);
    const can = canFor(w.ownerId, w.copy.journalRef?.id);
    if (!can['entry.note']) throw new Fail(403, 'This entry belongs to a journal that you do not review for.');
    const entry = entries.find((e) => e.detail.id === id);
    const trail: TrailEvent[] = [
      { seq: 90, at: w.submittedAt ?? w.updatedAt, actor: w.submitter, role: 'owner', action: 'submitted', changedFields: [], detail: { revisionId: '0123456789abcdef01234567', state: 'submitted' } },
      { seq: 89, at: '2026-11-17T15:02:00Z', actor: w.submitter, role: 'owner', action: 'saved', changedFields: ['evaluation/confidence', 'dataset/splits'] },
      ...(entry?.trail ?? []),
      ...(w.withdrawalRequested ? [{ seq: 91, at: w.updatedAt, actor: null, role: 'owner', action: 'removal-requested', changedFields: [], reason: w.withdrawalRequested.reason }] : []),
    ];
    return { working: workingView(w), published: entry?.detail, diff: w.copy.state === 'published' ? [] : diff(entry?.detail, w.copy), notes: clone(w.notes), trail, trailIntact: true, locked: false, copilotWarnings: [{ text: 'The PDF had hidden text that tries to direct AI tools, which was left out, so check every answer against the paper.', pages: [2] }],
      ...(w.copy.state === 'submitted' && w.copy.duplicates.length ? { duplicateMark: { submitterIsAuthor: false } } : {}),
      can: { ...can, ...(w.copy.state === 'submitted' ? {} : { 'entry.approve': false, 'entry.return': false, 'entry.reject': false }) }, assignedTo: w.assignedTo };
  }],
  ['POST', /^\/api\/reviewing\/([^/]+)\/(approve|return|reject)$/, (r, [, id, action]) => {
    const w = findWorking(id);
    checkRev(w, body<{ rev: number }>(r).rev);
    w.copy.state = action === 'approve' ? 'published' : action === 'reject' ? 'rejected' : 'draft';
    const message = body<{ message?: string }>(r).message;
    if (action === 'return') w.copy.returned = { at: new Date().toISOString(), from: { id: me()!.id, name: me()!.name }, text: message ?? '' };
    if (message) w.notes.push({ id: `m${Date.now()}`, at: new Date().toISOString(), from: { id: me()!.id, name: me()!.name }, audience: 'owner', text: message });
    touch(w);
    return null;
  }],
  ['PATCH', /^\/api\/reviewing\/([^/]+)\/correct$/, (r, [, id]) => {
    const w = findWorking(id);
    const b = body<{ rev: number; answers?: { path: string; value: string }[]; details?: DetailPatch[] }>(r);
    checkRev(w, b.rev);
    saveDetails(w, b.details ?? [], true);
    for (const a of b.answers ?? []) {
      const [s, k] = a.path.split('/');
      w.copy.content[s as 'dataset'][k] = a.value;
      w.copy.provenance[a.path] = { source: 'curator', accepted: true };
    }
    touch(w);
    return null;
  }],
  ['POST', /^\/api\/reviewing\/([^/]+)\/notes$/, (r, [, id]) => {
    const b = body<{ audience: 'reviewers' | 'owner'; text: string }>(r);
    findWorking(id).notes.push({ id: `n${Date.now()}`, at: new Date().toISOString(), from: { id: me()!.id, name: me()!.name }, ...b });
    return null;
  }],
  ['POST', /^\/api\/reviewing\/([^/]+)\/(flag|unflag|remove|restore)$/, (r, [, id, action]) => {
    const { detail } = findEntry(id);
    const b = body<{ kind?: Flag['kind']; reason: string }>(r);
    if (action === 'flag') detail.flag = { kind: b.kind ?? 'other', reason: b.reason, at: new Date().toISOString(), role: me()!.isAdmin ? 'admin' : 'curator', by: { id: me()!.id, name: me()!.name } };
    if (action === 'unflag') detail.flag = undefined;
    if (action === 'remove') detail.status = 'removed';
    if (action === 'restore') detail.status = 'published';
    return null;
  }],
  ['POST', /^\/api\/reviewing\/.+$/, () => null],

  // Admin
  ['GET', /^\/api\/admin\/overview$/, () => {
    needAdmin();
    const of = (state: string) => workings.filter((w) => w.copy.state === state).length;
    return {
      entries: { draft: of('draft'), submitted: of('submitted'), rejected: of('rejected'), published: entries.filter((e) => e.detail.status === 'published').length, removed: entries.filter((e) => e.detail.status === 'removed').length, flagged: entries.filter((e) => e.detail.flag).length },
      oldestWaitingDays: 9, removalRequests: workings.filter((w) => w.withdrawalRequested).length, openJournalRequests: journalRequests.filter((r) => r.state === 'open').length, openClaimRequests: claimRequests.filter((r) => r.state === 'open').length,
      accounts: adminAccounts.length, newAccounts30d: 2, suspended: adminAccounts.filter((a) => a.suspended).length, admins: 1, curators: 3,
      activity: entries.flatMap((e) => e.trail.map((t) => ({ ...t, stream: `stream-of-${e.detail.id}`, entry: e.detail.id }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10),
      copilot: { runsToday: 3, runs30d: 41, failed30d: 2, spentTodayUsd: 0.014, capUsd: 2 },
      mail: { waiting: 1, failed: 0, blocked: 2, lastSentAt: '2026-11-30T09:12:00Z', mode: 'allowlist' },
      generated: '2026-11-30T12:00:00Z',
    };
  }],
  ['GET', /^\/api\/admin\/entries$/, (_r, _m, q) => {
    needAdmin();
    const text = (q.get('q') ?? '').toLowerCase();
    let items: QueueItem[] = [
      ...queueItems(),
      ...entries.filter((e) => !workings.some((w) => w.copy.id === e.detail.id)).map((e) => ({ ...summary(e.detail), status: e.detail.status, submittedAt: null, waitingDays: 0, submitter: e.detail.owner ?? null, duplicates: 0, duplicateOf: [], possibleDuplicate: false, aiAnswers: 0 })),
    ].filter((i) => i.title.toLowerCase().includes(text) && (!q.get('owner') || i.submitter?.id === q.get('owner')) && (!q.get('journal') || (i.journalRef?.id ?? 'none') === q.get('journal')));
    const counts: Record<string, number> = { flagged: items.filter((i) => i.flag).length, removal_requested: items.filter((i) => i.removalRequested).length };
    for (const i of items) counts[i.status] = (counts[i.status] ?? 0) + 1;
    if (q.get('flagged')) items = items.filter((i) => !!i.flag === (q.get('flagged') === 'true'));
    const state = q.get('state') ?? 'all';
    if (state === 'removal_requested') items = items.filter((i) => i.removalRequested);
    else if (state !== 'all') items = items.filter((i) => i.status === state);
    return { ...page(items, q), counts };
  }],
  ['GET', /^\/api\/admin\/accounts\/([^/]+)$/, (_r, [, id]) => {
    needAdmin();
    const a = adminAccounts.find((x) => x.id === id);
    if (!a) throw new Fail(404, 'There is no account with this id.');
    return clone({
      account: a,
      logins: a.providers.map((provider) => ({ provider, issuer: `https://${provider}.example.org`, subject: `subject-of-${a.id}`, linkedAt: a.createdAt, valid: provider !== 'lslogin' || a.id !== people.kwame.id })),
      grants: Object.values(grants).flat().filter((g) => g.account.id === id).map((g) => ({ ...g, journal: { id: g.journalId, name: journals.find((j) => j.id === g.journalId)?.name ?? '' } })),
      entries: entries.filter((e) => e.ownerId === id).map((e) => ({ ...summary(e.detail), status: e.detail.status, rev: 1, owned: true })),
      activity: entries.flatMap((e) => e.trail.map((t) => ({ ...t, stream: `stream-of-${e.detail.id}`, entry: e.detail.id }))).filter((t) => t.actor?.id === id).sort((x, y) => y.at.localeCompare(x.at)).slice(0, 20),
    });
  }],
  ['GET', /^\/api\/admin\/accounts$/, (_r, _m, q) => {
    needAdmin();
    const text = (q.get('q') ?? '').toLowerCase();
    const found = adminAccounts
      .filter((a) => `${a.name} ${a.orcid ?? ''} ${a.email ?? ''}`.toLowerCase().includes(text))
      .filter((a) => !q.get('role') || (q.get('role') === 'admin' ? a.isAdmin : a.curatorOf.length > 0))
      .filter((a) => !q.get('provider') || a.providers.includes(q.get('provider')!))
      .filter((a) => !q.get('suspended') || a.suspended === (q.get('suspended') === 'true'));
    return page(found, q, 25);
  }],
  ['PATCH', /^\/api\/admin\/accounts\/(.+)$/, (r, [, id]) => { const a = adminAccounts.find((x) => x.id === id); if (a) a.suspended = body<{ suspended: boolean }>(r).suspended; return null; }],
  ['GET', /^\/api\/admin\/journals$/, (_r, _m, q) => {
    needAdmin();
    const text = (q.get('q') ?? '').toLowerCase();
    return clone(journals.filter((j) => `${j.name} ${j.issns.join(' ')}`.toLowerCase().includes(text) && (!q.get('active') || j.active === (q.get('active') === 'true'))));
  }],
  ['PATCH', /^\/api\/admin\/journals\/(.+)$/, (r, [, id]) => { Object.assign(journals.find((j) => j.id === id)!, r.body); return null; }],
  ['POST', /^\/api\/admin\/journals$/, (r) => { const j = { id: `91000${journals.length + 1}0`, active: false, entries: 0, usesRegistry: false, ...body<{ name: string; issns: string[]; kind: 'journal' }>(r) }; journals.push(j); return j; }],
  ['GET', /^\/api\/admin\/journals\/([^/]+)\/grants$/, (_r, [, id]) => { needAdmin(); return clone(grants[id] ?? []); }],
  ['POST', /^\/api\/admin\/journals\/([^/]+)\/grants$/, (r, [, id]) => {
    const b = body<{ accountId: string; endsAt?: string }>(r);
    const a = adminAccounts.find((x) => x.id === b.accountId)!;
    const grant = { id: `g${Date.now()}`, journalId: id, account: { id: a.id, name: a.name }, grantedBy: people.lena, grantedAt: new Date().toISOString(), endsAt: b.endsAt, state: 'live' as const, valid: true };
    (grants[id] ??= []).push(grant);
    const j = journals.find((x) => x.id === id);
    if (j?.active) a.curatorOf.push({ id: j.id, name: j.name });
    return clone(grant);
  }],
  ['DELETE', /^\/api\/admin\/grants\/(.+)$/, (_r, [, id]) => { for (const list of Object.values(grants)) for (const g of list) if (g.id === id) { Object.assign(g, { state: 'revoked', valid: false, revokedAt: new Date().toISOString() }); const a = adminAccounts.find((x) => x.id === g.account.id); if (a) a.curatorOf = a.curatorOf.filter((c) => c.id !== g.journalId); } return null; }],
  ['GET', /^\/api\/admin\/claim-requests$/, (_r, _m, q) => { needAdmin(); return clone(claimRequests.filter((x) => !q.get('state') || x.state === q.get('state'))); }],
  ['PATCH', /^\/api\/admin\/claim-requests\/(.+)$/, (r, [, id]) => {
    needAdmin();
    const b = body<{ state: 'approved' | 'declined'; reason?: string }>(r);
    const x = claimRequests.find((c) => c.id === id)!;
    if (x.state !== 'open') throw new Fail(409, 'This request has already been answered, so reload the list.');
    Object.assign(x, { state: b.state, reason: b.reason, decidedAt: new Date().toISOString(), decidedBy: { id: me()!.id, name: me()!.name } });
    if (b.state === 'approved' && x.entry) x.entry.owner = { id: x.requester.id, name: x.requester.name };
    return clone(x);
  }],
  ['GET', /^\/api\/admin\/journal-requests$/, () => { needAdmin(); return clone(journalRequests.filter((x) => x.state === 'open')); }],
  ['PATCH', /^\/api\/admin\/journal-requests\/(.+)$/, (r, [, id]) => { journalRequests.find((x) => x.id === id)!.state = body<{ state: 'added' }>(r).state; return null; }],
  ['POST', /^\/api\/admin\/entries\/([^/]+)\/assign$/, (r, [, id]) => { const a = adminAccounts.find((x) => x.id === body<{ accountId: string }>(r).accountId); findWorking(id).assignedTo = a ? { id: a.id, name: a.name } : undefined; return null; }],
  ['POST', /^\/api\/admin\/entries\/assign$/, (r) => {
    const b = body<{ ids: string[]; accountId: string }>(r);
    const a = adminAccounts.find((x) => x.id === b.accountId)!;
    const results = b.ids.map((id) => {
      const w = findWorking(id);
      if (w.ownerId === a.id) return { id, ok: false, message: 'This person does not review for the journal, so give them access first.' };
      w.assignedTo = { id: a.id, name: a.name };
      return { id, ok: true };
    });
    return { results };
  }],
  ['POST', /^\/api\/admin\/entries\/.+$/, () => null],
  ['GET', /^\/api\/admin\/audit$/, (_r, _m, q) => {
    needAdmin();
    const all = entries
      .flatMap((e) => e.trail.map((t) => ({ ...t, stream: `stream-of-${e.detail.id}`, entry: e.detail.id, intact: q.get('stream') !== 'broken' })))
      .filter((t) => !q.get('stream') || q.get('stream') === 'broken' || t.stream.includes(q.get('stream')!))
      .filter((t) => !q.get('actor') || t.actor?.id === q.get('actor'))
      .filter((t) => !q.get('action') || t.action === q.get('action'))
      .filter((t) => (!q.get('from') || t.at.slice(0, 10) >= q.get('from')!) && (!q.get('to') || t.at.slice(0, 10) <= q.get('to')!))
      .sort((a, b) => b.at.localeCompare(a.at));
    return page(all, q, 50);
  }],

  // Copilot
  ['GET', /^\/api\/copilot\/modes$/, () => ({ modes: COPILOT_MODES })],
  ['GET', /^\/api\/copilot\/runs\/latest$/, (_r, _m, q) => { need(); return { run: latestRun(q.get('entryId') ?? '') }; }],
  ['POST', /^\/api\/copilot\/runs\/cancel$/, () => { need(); cancelRun(); return null; }],
  ['GET', /^\/api\/copilot\/options$/, () => {
    need();
    return {
      builtins: [
        {
          id: 'deepseek',
          provider: 'DeepSeek', model: 'deepseek-flash', company: 'Hangzhou DeepSeek Artificial Intelligence Co., Ltd.', country: 'China', consentVersion: '2026-12-17.1', runsLeftToday: 4, runsPerDay: 5, available: true,
          disclosure: [
            'The default model is DeepSeek Flash. Hangzhou DeepSeek Artificial Intelligence Co., Ltd. runs it, in China.',
            'The text of your paper is sent to that company. Its privacy policy of 10 February 2026 says it processes and stores personal data in China.',
            'Its platform terms, in effect since 29 April 2026, do not exclude the use of what you send to train models.',
            'It gives no fixed period after which it deletes data.',
            'The law of mainland China governs its terms.',
            'The Registry removes email addresses from the text before sending it. Author names and other details in the paper stay in the text.',
            'Do not send a confidential paper or one under review. Use your own model or the agent skill for those.',
            'Copilot makes mistakes. Check every answer against the paper before you accept it.',
            'These facts were checked on 30 November 2026.',
          ],
        },
        {
          id: 'ai4eosc', provider: 'AI4EOSC', model: 'AI4EOSC/mistralai/Mistral-Small-3.1-24B-Instruct-2503', company: 'IFCA-CSIC for the AI4EOSC initiative', country: 'Spain', consentVersion: '2026-12-17.1', runsLeftToday: 5, runsPerDay: 5, available: true,
          disclosure: [
            'The AI4EOSC model is a Mistral model, with a Qwen model that finds the passages of your paper to read. The AI4EOSC initiative runs both on European research infrastructure, coordinated by IFCA-CSIC in Santander, Spain.',
            'The text of your paper is sent to that service in passages. Its privacy policy says the API stores nothing sent to it, apart from server logs of the address, time, length, size and errors of each request.',
            'Copilot makes mistakes. Check every answer against the paper before you accept it.',
          ],
        },
      ],
      ownModel: { customHosts: !sessionStorage.getItem('example-known-hosts'), disclosure: ['The text of your paper is sent to the address you give, under the terms you have with the company that runs it.'], presets: [
        { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.example.org/v1', keyUrl: 'https://keys.example.org/openai', modelsUrl: 'https://models.example.org/openai', main: true, models: ['example-large', 'example-small'] },
        { id: 'anthropic', label: 'Anthropic', baseUrl: 'https://api.anthropic.example.org/v1', keyUrl: 'https://keys.example.org/anthropic', modelsUrl: 'https://models.example.org/anthropic', main: true },
        { id: 'gemini', label: 'Google Gemini', baseUrl: 'https://gemini.example.org/v1beta/openai', keyUrl: 'https://keys.example.org/gemini', modelsUrl: 'https://models.example.org/gemini', main: true },
        { id: 'mistral', label: 'Mistral', baseUrl: 'https://api.mistral.example.org/v1', keyUrl: 'https://keys.example.org/mistral', modelsUrl: 'https://models.example.org/mistral' },
        { id: 'xai', label: 'xAI Grok', baseUrl: 'https://xai.example.org/v1', keyUrl: 'https://keys.example.org/xai', modelsUrl: 'https://models.example.org/xai' },
        { id: 'groq', label: 'Groq', baseUrl: 'https://groq.example.org/v1', keyUrl: 'https://keys.example.org/groq', modelsUrl: 'https://models.example.org/groq' },
      ] },
      maxPdfMb: 20,
    };
  }],
];

export const mockInterceptor: HttpInterceptorFn = (request): Observable<HttpResponse<unknown>> => {
  const [path, search = ''] = request.urlWithParams.split('?');
  const query = new URLSearchParams(search);
  for (const [method, pattern, handler] of routes) {
    const match = method === request.method && pattern.exec(path);
    if (!match) continue;
    try {
      const value = handler(request, match, query);
      return of(new HttpResponse({ status: value === null ? 204 : 200, body: value })).pipe(delay(wait()));
    } catch (error) {
      if (!(error instanceof Fail)) throw error;
      const failure = new HttpErrorResponse({
        status: error.status,
        url: request.url,
        error: { statusCode: error.status, message: error.message, ...error.extra },
      });
      return throwError(() => failure);
    }
  }
  return throwError(() => new HttpErrorResponse({ status: 404, url: request.url, error: { statusCode: 404, message: `The example data has no ${request.method} ${path}.` } }));
};

/** Sends the answers of a made-up run as real NDJSON, in small pieces, so the reader is tested too. */
export const mockStream: typeof fetch = async (_input, init) => {
  const form = init?.body as FormData;
  const run = startRun(String(form.get('entryId')), form.get('task') === 'details' ? 'details' : 'answers', String(form.get('model') ?? 'deepseek-flash'));
  const encoder = new TextEncoder();
  const signal = init?.signal;
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: CopilotEvent): void => {
        const bytes = encoder.encode(JSON.stringify(event) + '\n');
        controller.enqueue(bytes.slice(0, 20));
        controller.enqueue(bytes.slice(20));
      };
      send({ type: 'stage', stage: 'reading', message: 'Reading the paper' });
      send({ type: 'started', runId: run.runId, model: run.model, promptVersion: promptVersionOf(form, run.task), pages: 0, characters: 51_200 });
      send({ type: 'warning', code: 'ai_instructions', message: RUN_WARNINGS[0].text, document: 0, page: 4 });
      send({ type: 'stage', stage: 'checking', message: 'Checking that the paper describes a machine learning method' });
      if (run.notMl) {
        send({ type: 'gate', isMachineLearning: false, reason: 'The paper is an opinion piece.' });
        send({ type: 'error', code: 'not_ml', message: 'Copilot found no machine learning method in this paper, but you can still fill in the form by hand.', fatal: true });
        return controller.close();
      }
      send({ type: 'gate', isMachineLearning: true, reason: 'The paper trains and tests a classifier.' });
      send({ type: 'stage', stage: 'drafting', message: run.task === 'details' ? 'Drafting details' : 'Drafting answers' });
      let sent = 0;
      while (open) {
        // The page was left: the reader is gone, and the run goes on by the clock.
        if (signal?.aborted) return controller.error(new DOMException('Aborted', 'AbortError'));
        const now = current() ?? run;
        // Read first, so that an answer that comes meanwhile is sent before the run ends.
        const state = stateOf(now);
        const drafts = now.task === 'details' ? detailsOf(now) : answersOf(now);
        for (const draft of drafts.slice(sent)) {
          send('key' in draft ? { type: 'detail', ...draft } : { type: 'answer', ...draft });
          sent++;
          send({ type: 'progress', done: sent, total: now.task === 'details' ? ALL_DETAILS.length : 21 });
          send({ type: 'usage', inputTokens: 2_000 + 640 * sent, outputTokens: 180 * sent, costUsd: 0.0002 * sent });
        }
        if (state === 'cancelled') return controller.close();
        if (state === 'failed') {
          send({ type: 'error', code: 'provider_down', message: 'The model did not answer, so please try again in a few minutes.', fatal: true });
          return controller.close();
        }
        if (state === 'done') {
          if (now.task !== 'details' && !findWorking(now.entryId).copy.publication.doi) {
            send({ type: 'publication', field: 'title', value: 'Counting invented marbles with a small model', page: 1 });
            send({ type: 'publication', field: 'year', value: '2024', page: 1 });
            send({ type: 'publication', field: 'doi', value: '10.5555/example.nothing', page: 1 });
          }
          if (now.task !== 'details') {
            for (const review of RUN_REVIEWS) send({ type: 'review', ...review });
          }
          send({ type: 'done', answers: sent });
          return controller.close();
        }
        await pause(30);
      }
    },
    cancel() {
      open = false;
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } });
};

/** Lets a test act as a second person who saves the same entry. */
(window as unknown as Record<string, unknown>)['exampleSaveByOther'] = (id: string, path: string, value: string) => {
  const w = findWorking(id);
  const [s, k] = path.split('/');
  w.copy.content[s as 'dataset'][k] = value;
  w.copy.provenance[path] = { source: 'curator', accepted: true };
  touch(w);
};
