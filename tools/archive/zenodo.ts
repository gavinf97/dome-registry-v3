import { FILE_NAME, MANIFEST, parseManifest } from './manifest';
import type { Manifest } from './manifest';
import { CONCEPT, isObject, plain, SafeError } from './names';
import { Client, HttpError, ZENODO, ZENODO_SANDBOX, zenodoOrigin } from './net';
import type { ClientOptions } from './net';
import { md5 } from './records';

export interface Site {
  kind: 'live' | 'sandbox';
  origin: string;
  concept: string;
}

export const LIVE: Site = { kind: 'live', origin: ZENODO, concept: CONCEPT };
export const sandbox = (concept: string): Site => ({
  kind: 'sandbox',
  origin: ZENODO_SANDBOX,
  concept,
});

/** The one record these commands may touch. Checked again whenever a client is made. */
export function assertSite(site: Site): void {
  zenodoOrigin(site.origin);
  if (site.kind === 'live' && site.concept !== CONCEPT)
    throw new SafeError(`Only Zenodo record ${CONCEPT} may be used. Nothing was sent.`);
  if (site.kind === 'sandbox' && site.origin === ZENODO)
    throw new SafeError('The sandbox may not be zenodo.org. Nothing was sent.');
  if (!/^\d{1,12}$/.test(site.concept)) throw new SafeError('The record number is not a number.');
}

const digits = (value: unknown): string => {
  const text = String(value ?? '');
  return /^\d{1,12}$/.test(text) ? text : '';
};
const checksum = (value: unknown): string => String(value ?? '').replace(/^md5:/, '');

export interface RemoteFile {
  name: string;
  size: number;
  md5: string;
}

export interface PublicRecord {
  id: string;
  doi: string;
  conceptDoi: string;
  version: string | null;
  date: string | null;
  files: RemoteFile[];
}

function parseRecord(value: unknown, site: Site): PublicRecord {
  if (!isObject(value)) throw new SafeError('Zenodo gave a record this tool cannot read.');
  const id = digits(value.id);
  const metadata = isObject(value.metadata) ? value.metadata : {};
  if (digits(value.conceptrecid) !== site.concept)
    throw new SafeError(
      `Zenodo gave a record of another concept, and only ${site.concept} may be used. Stopped.`,
    );
  const relations = isObject(metadata.relations) ? metadata.relations.version : undefined;
  if (Array.isArray(relations) && isObject(relations[0]) && relations[0].is_last === false)
    throw new SafeError('Zenodo gave a version that is not the newest. Try again later.');
  const doi = String(value.doi ?? '');
  const conceptDoi = String(value.conceptdoi ?? '');
  if (
    !id ||
    !new RegExp(`^10\\.\\d{4,9}/zenodo\\.${id}$`).test(doi) ||
    !new RegExp(`^10\\.\\d{4,9}/zenodo\\.${site.concept}$`).test(conceptDoi)
  )
    throw new SafeError('Zenodo gave a record with an unexpected DOI. Stopped.');
  const files = (Array.isArray(value.files) ? value.files : []).map((f): RemoteFile => {
    const file = isObject(f) ? f : {};
    const name = String(file.key ?? file.filename ?? '');
    if (!FILE_NAME.test(name)) throw new SafeError('Zenodo lists a file with an unexpected name.');
    return { name, size: Number(file.size ?? file.filesize) || 0, md5: checksum(file.checksum) };
  });
  const date = plain(metadata.publication_date, 10);
  return {
    id,
    doi,
    conceptDoi,
    version: plain(metadata.version, 40) || null,
    date: /^\d{4}-\d\d-\d\d$/.test(date) ? date : null,
    files,
  };
}

/** Reads the public record. Never has a token. */
export class PublicZenodo {
  private readonly client: Client;

  constructor(
    readonly site: Site,
    options: Pick<ClientOptions, 'signal' | 'retryMs'> = {},
  ) {
    assertSite(site);
    this.client = new Client({ ...options, origin: site.origin, followRedirects: true });
  }

  /** The address of the concept leads to its newest version. */
  async newest(): Promise<PublicRecord> {
    const { concept } = this.site;
    try {
      return parseRecord(await this.client.json('GET', `/api/records/${concept}`), this.site);
    } catch (err) {
      if (!(err instanceof HttpError) || err.status !== 404) throw err;
    }
    const found = await this.client.json(
      'GET',
      `/api/records?q=conceptrecid:${concept}&size=1&sort=mostrecent`,
    );
    const hits = isObject(found) && isObject(found.hits) ? found.hits.hits : undefined;
    if (!Array.isArray(hits) || !hits.length)
      throw new SafeError(`Zenodo shows no published version of ${concept}.`);
    return parseRecord(hits[0], this.site);
  }

  async file(record: PublicRecord, name: string): Promise<Buffer | null> {
    const listed = record.files.find((f) => f.name === name);
    if (!listed) return null;
    const { bytes } = await this.client.send(
      'GET',
      `/api/records/${record.id}/files/${encodeURIComponent(name)}/content`,
    );
    if (md5(bytes) !== listed.md5)
      throw new SafeError(`${name} does not match the checksum Zenodo gives for it. Stopped.`);
    return bytes;
  }

  async manifest(record: PublicRecord): Promise<Manifest | null> {
    const bytes = await this.file(record, MANIFEST);
    return bytes && parseManifest(bytes.toString('utf8'));
  }

  /** The older script wrote its count to a small file of its own. */
  async entries(record: PublicRecord, manifest: Manifest | null): Promise<number | null> {
    if (manifest) return manifest.counts.entries;
    const old = record.files.find((f) => /^DOME_Registry_Metadata_\d{8}\.json$/.test(f.name));
    const bytes = old && old.size < 100_000 ? await this.file(record, old.name) : null;
    if (!bytes) return null;
    try {
      const { total_records: total } = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
      return Number.isInteger(total) ? (total as number) : null;
    } catch {
      return null;
    }
  }
}

export interface Deposition {
  id: string;
  submitted: boolean;
  state: string;
  created: number;
  bucket: string;
  latestDraft: string;
  metadata: Record<string, unknown>;
}

/** The deposit API. Every answer about a record is checked against the one allowed concept. */
export class Deposits {
  private readonly client: Client;

  constructor(
    readonly site: Site,
    token: string,
    options: Pick<ClientOptions, 'signal' | 'write' | 'retryMs'>,
  ) {
    assertSite(site);
    this.client = new Client({ ...options, origin: site.origin, token });
  }

  private parse(value: unknown): Deposition {
    if (!isObject(value)) throw new SafeError('Zenodo gave a deposit this tool cannot read.');
    if (digits(value.conceptrecid) !== this.site.concept)
      throw new SafeError(
        `Zenodo gave a record of another concept, and only ${this.site.concept} may be used. Stopped.`,
      );
    const links = isObject(value.links) ? value.links : {};
    const id = digits(value.id);
    if (!id) throw new SafeError('Zenodo gave a deposit without a number.');
    return {
      id,
      submitted: value.submitted === true,
      state: plain(value.state, 40),
      created: Date.parse(String(value.created ?? '')),
      bucket: String(links.bucket ?? ''),
      latestDraft: String(links.latest_draft ?? ''),
      metadata: isObject(value.metadata) ? value.metadata : {},
    };
  }

  async get(id: string): Promise<Deposition> {
    const found = this.parse(await this.client.json('GET', `/api/deposit/depositions/${id}`));
    if (found.id !== id) throw new SafeError('Zenodo gave another record than the one asked for.');
    return found;
  }

  /** The versions of the concept, drafts too. Rows of another concept are ignored. */
  async versions(): Promise<Deposition[]> {
    const rows = await this.client.json(
      'GET',
      `/api/deposit/depositions?q=conceptrecid:${this.site.concept}&all_versions=true&size=100`,
    );
    if (!Array.isArray(rows)) throw new SafeError('Zenodo gave a list this tool cannot read.');
    if (rows.length >= 100)
      throw new SafeError('Zenodo lists too many versions to be sure of them all. Stopped.');
    return rows
      .filter((r) => isObject(r) && digits(r.conceptrecid) === this.site.concept)
      .map((r) => this.parse(r));
  }

  /** The clock of Zenodo, so that a draft made earlier can be told from a new one. */
  async clock(): Promise<number> {
    const { date } = await this.client.send(
      'GET',
      `/api/deposit/depositions?q=conceptrecid:${this.site.concept}&size=1`,
    );
    const now = Date.parse(date ?? '');
    if (Number.isNaN(now)) throw new SafeError('Zenodo gave no date with its answer. Stopped.');
    return now;
  }

  /** Gives the number of the new draft. Zenodo answers with the old draft when there is one. */
  async newVersion(of: string): Promise<string> {
    const made = this.parse(
      await this.client.json('POST', `/api/deposit/depositions/${of}/actions/newversion`),
    );
    const prefix = `${this.site.origin}/api/deposit/depositions/`;
    const id = made.latestDraft.startsWith(prefix)
      ? digits(made.latestDraft.slice(prefix.length))
      : '';
    if (!id) throw new SafeError('Zenodo did not say which draft it made.');
    return id;
  }

  async files(id: string): Promise<(RemoteFile & { fileId: string })[]> {
    const rows = await this.client.json('GET', `/api/deposit/depositions/${id}/files`);
    if (!Array.isArray(rows)) throw new SafeError('Zenodo gave a list this tool cannot read.');
    return rows.map((r) => {
      const row = isObject(r) ? r : {};
      const fileId = String(row.id ?? '');
      if (!/^[A-Za-z0-9-]{1,64}$/.test(fileId))
        throw new SafeError('Zenodo lists a file without a usable id.');
      return {
        fileId,
        name: String(row.filename ?? ''),
        size: Number(row.filesize) || 0,
        md5: checksum(row.checksum),
      };
    });
  }

  async removeFile(id: string, fileId: string): Promise<void> {
    await this.client.send('DELETE', `/api/deposit/depositions/${id}/files/${fileId}`);
  }

  async upload(draft: Deposition, name: string, bytes: Buffer): Promise<string> {
    const prefix = `${this.site.origin}/api/files/`;
    const bucket = draft.bucket.startsWith(prefix) ? draft.bucket.slice(prefix.length) : '';
    if (!/^[A-Za-z0-9-]{1,64}$/.test(bucket))
      throw new SafeError('Zenodo gave an unexpected place for the files. Stopped.');
    const answer = await this.client.json('PUT', `/api/files/${bucket}/${name}`, { bytes });
    return isObject(answer) ? checksum(answer.checksum) : '';
  }

  async setMetadata(id: string, metadata: Record<string, unknown>): Promise<void> {
    await this.client.send('PUT', `/api/deposit/depositions/${id}`, { json: { metadata } });
  }

  async discard(id: string): Promise<void> {
    const draft = await this.get(id);
    if (draft.submitted) throw new SafeError('That record is published and was left alone.');
    await this.client.send('DELETE', `/api/deposit/depositions/${id}`);
  }

  async publish(id: string): Promise<void> {
    await this.client.send('POST', `/api/deposit/depositions/${id}/actions/publish`);
  }
}

export const draftAddress = (site: Site, id: string): string => `${site.origin}/uploads/${id}`;
