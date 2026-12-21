import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Response } from 'express';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { Model, Types } from 'mongoose';
import { DraftedAnswer, DraftedDetail, proveAnswer, proveDetail } from '../common/copilot-proof';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import {
  COPILOT_ANSWERS_MODEL,
  COPILOT_RUN_MODEL,
  CopilotAnswers,
  CopilotRun,
  Entry,
  ENTRY_MODEL,
  Revision,
  REVISION_MODEL,
} from '../models';
import { Actor, can } from '../permissions/permissions';
import { IdentifierResolver, Resolved } from '../seams';
import { CopilotOptionsDto, LatestRunDto, RunCopilotDto } from './copilot.dto';
import { ModelAddress, parseAddress } from './address';
import {
  BUILTIN_IDS,
  BuiltinId,
  BUILTINS,
  builtinOf,
  CONSENT_VERSION,
  OWN_DISCLOSURE,
} from './disclosure';
import { CopilotEvent, lines, parseEvent, Task } from './events';
import { chosenMode, modeRequest } from './modes';
import { KNOWN_HOSTS, presetsFor, providerOf } from './presets';
import { dayOf, SpendService } from './spend.service';
import { makeTicket } from './ticket';
import { explain, MAX_WARNINGS } from './warnings';
import { MAX_PDF_MB, StoredPdf } from './upload';
import { BuiltinHealth, CopilotClient, CopilotHealth, ExtractInput, NotStarted } from './upstream';

/** The most one run on a built-in model may cost. It is reserved before the run starts, for a model with a price. */
export const MAX_RUN_USD = 0.2;
/** Runs of one person on hosts we do not know, in one day. */
export const MAX_CUSTOM_RUNS = 30;
/** The provider in the record of a run on a host we do not know. */
const CUSTOM = 'custom';
const RUN_MS = 25 * 60_000;
const KEEP_ANSWERS_MS = 365 * 24 * 60 * 60_000;
const TIME = 5000;
const EDITABLE_STATES = new Set(['draft', 'changes_requested', 'rejected', 'published']);
const KEY = /^[\x21-\x7e]{8,512}$/;

interface Target {
  entryId: Types.ObjectId;
  title?: string;
  pmcid?: string;
  /** Used to find a PMCID when the entry has none. */
  identifier?: string;
}

interface Outcome {
  state: CopilotRun['state'];
  inputTokens?: number;
  outputTokens?: number;
  /** The service refused before it began, so the run does not count. */
  notStarted?: boolean;
  /** Known only when the run came to a clean end. */
  costUsd?: number;
}

@Injectable()
export class CopilotService {
  private readonly logger = new Logger(CopilotService.name);
  /** Runs in this process, so that their owner can cancel them. */
  private readonly active = new Map<string, AbortController>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly client: CopilotClient,
    private readonly spend: SpendService,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    @InjectModel(COPILOT_RUN_MODEL) private readonly runs: Model<CopilotRun>,
    @InjectModel(COPILOT_ANSWERS_MODEL) private readonly kept: Model<CopilotAnswers>,
    @Optional() private readonly resolver?: IdentifierResolver,
  ) {}

  async options(actor: Actor): Promise<CopilotOptionsDto> {
    const accountId = new Types.ObjectId(actor.accountId);
    const [health, used, room] = await Promise.all([
      this.client.health(),
      Promise.all(BUILTIN_IDS.map((id) => this.builtinRunsToday(accountId, id))),
      this.spend.hasRoom(dayOf(new Date()), MAX_RUN_USD, this.config.copilot.dailySpendCapUsd),
    ]);
    const runsPerDay = this.config.copilot.dailyRunsPerUser;
    const builtins = BUILTIN_IDS.map((id, i) => {
      const { priced, ...facts } = BUILTINS[id];
      const found = health?.defaults.find((d) => d.id === id);
      const runsLeftToday = Math.max(0, runsPerDay - (used[i] ?? 0));
      const reason = this.whyNot(id, health, found, runsLeftToday, room || !priced);
      return {
        id,
        ...facts,
        model: found?.model ?? '',
        consentVersion: CONSENT_VERSION,
        runsLeftToday,
        runsPerDay,
        available: reason === undefined,
        ...(reason === undefined ? {} : { reason }),
      };
    });
    return {
      builtins,
      ownModel: {
        presets: presetsFor(this.customHosts(health)),
        customHosts: this.customHosts(health),
        disclosure: OWN_DISCLOSURE,
      },
      maxPdfMb: MAX_PDF_MB,
    };
  }

  /** Needs the key that signs tickets, and the relay with its proxy. */
  private customHosts(health: CopilotHealth | null): boolean {
    return Boolean(this.config.copilot.relayKey) && health?.relayAvailable === true;
  }

  /** The address of an own model, or undefined with the default model. */
  private ownAddress(dto: RunCopilotDto, key: string | undefined): ModelAddress | undefined {
    if (dto.choice !== 'own') {
      if (dto.model || dto.baseUrl || dto.pipeline || dto.mode)
        throw new BadRequestException('The model can be chosen only with your own key.');
      return undefined;
    }
    if (!dto.baseUrl) throw new BadRequestException('Add the API address and try again.');
    const address = parseAddress(dto.baseUrl);
    if (!address)
      throw new BadRequestException(
        'Give the full https address of a public API, such as https://api.example.org/v1',
      );
    if (!dto.model) throw new BadRequestException('Add the name of the model and try again.');
    if (!KEY.test(key ?? '')) throw new BadRequestException('Add your API key and try again.');
    return address;
  }

  private whyNot(
    id: BuiltinId,
    health: CopilotHealth | null,
    found: BuiltinHealth | undefined,
    left: number,
    room: boolean,
  ): string | undefined {
    const name = BUILTINS[id].provider;
    if (!this.client.configured) return 'Copilot is not set up on this server.';
    if (!health) return 'Copilot is not available, please try again later.';
    if (!found?.available) return offMessage(name);
    if (left === 0) return usedMessage(name);
    if (!room) return budgetMessage(name);
    return undefined;
  }

  /** Checks everything, then streams events to `res`. Throws only before the first byte is sent. */
  async run(
    actor: Actor,
    dto: RunCopilotDto,
    pdfs: StoredPdf[],
    key: string | undefined,
    res: Response,
  ): Promise<void> {
    if (!this.client.configured)
      throw new ServiceUnavailableException('Copilot is not set up on this server.');
    if (dto.consentVersion !== CONSENT_VERSION)
      throw new ConflictException(
        'The notice about Copilot has changed, so reload the page and read it again.',
      );
    const own = this.ownAddress(dto, key);
    const builtin = own ? undefined : builtinOf(dto.choice);
    if (!own && !builtin) throw new BadRequestException('Choose a model and try again.');
    // A details run drafts in one way only, so a mode is not used.
    const mode = dto.task === 'details' ? undefined : chosenMode(dto.mode, dto.pipeline);
    if (mode === null) throw new BadRequestException('Choose one way of drafting and try again.');
    const target = await this.target(actor, dto.entryId);
    const text = await this.source(dto, pdfs, target);
    const health = await this.client.health();
    if (!health)
      throw new ServiceUnavailableException('Copilot is not available, please try again later.');
    const asked = mode && modeRequest(mode, health.modes);
    if (asked === null)
      throw new BadRequestException(
        'Copilot on this server cannot draft that way yet, so choose another way of drafting.',
      );
    const found = builtin ? health.defaults.find((d) => d.id === builtin) : undefined;
    if (builtin && !found?.available)
      throw new ServiceUnavailableException(offMessage(BUILTINS[builtin].provider));
    if (own && !KNOWN_HOSTS.has(own.host) && !this.customHosts(health))
      throw new ServiceUnavailableException(
        'This server can call only the listed companies at the moment, so choose one of those.',
      );

    const run = await this.begin(
      actor,
      dto,
      target,
      health,
      own,
      builtin && { id: builtin, model: found!.model },
    );
    const day = dayOf(run.startedAt);
    let reserved = 0;
    const abort = new AbortController();
    const runId = run._id.toHexString();
    this.active.set(runId, abort);
    try {
      if (builtin && BUILTINS[builtin].priced) {
        if (!(await this.spend.reserve(day, MAX_RUN_USD, this.config.copilot.dailySpendCapUsd)))
          throw new HttpException(budgetMessage(BUILTINS[builtin].provider), 429);
        reserved = MAX_RUN_USD;
      }
    } catch (err) {
      this.active.delete(runId);
      await this.runs.deleteOne({ _id: run._id }).maxTimeMS(TIME);
      throw err;
    }

    let outcome: Outcome = { state: 'failed' };
    try {
      const input: ExtractInput = {
        request: {
          runId,
          task: dto.task ?? 'answers',
          provider: builtin ? `default:${builtin}` : 'own',
          ...(own ? { baseUrl: own.base, model: run.model, ...this.ticketFor(runId, own) } : {}),
          ...(target.title ? { title: target.title } : {}),
          ...(dto.task !== 'details' && !(target.title && (target.pmcid ?? target.identifier))
            ? { publication: true }
            : {}),
          ...(asked ?? {}),
          maxCostUsd: own ? 0 : MAX_RUN_USD,
        },
        pdfs,
        text,
        modelKey: own ? key : undefined,
      };
      outcome = await this.relay(run, input, abort, res);
    } catch (err) {
      if (err instanceof NotStarted) {
        outcome = { state: 'failed', notStarted: true, costUsd: 0 };
        throw new HttpException(err.message, err.status);
      }
      outcome = { state: abort.signal.aborted ? 'cancelled' : 'failed' };
      this.logger.warn(`Run ${run._id.toHexString()} ended early (${outcome.state})`);
      if (abort.signal.aborted) return;
      if (!res.headersSent)
        throw new ServiceUnavailableException('Copilot is not available, please try again later.');
    } finally {
      this.active.delete(runId);
      await this.finish(run, day, reserved, outcome);
      if (res.headersSent && !res.writableEnded) res.end();
    }
  }

  /** Only for a host that model-relay calls. Nobody but the API can make one. */
  /** The models at a person's own address, with their key. Nothing is stored. */
  async models(actor: Actor, baseUrl: string, key: string | undefined): Promise<string[]> {
    if (!this.client.configured)
      throw new ServiceUnavailableException('Copilot is not set up on this server.');
    const address = parseAddress(baseUrl);
    if (!address)
      throw new BadRequestException(
        'Give the full https address of a public API, such as https://api.example.org/v1',
      );
    if (!KEY.test(key ?? '')) throw new BadRequestException('Add your API key and try again.');
    const health = await this.client.health();
    if (!health)
      throw new ServiceUnavailableException('Copilot is not available, please try again later.');
    if (!KNOWN_HOSTS.has(address.host) && !this.customHosts(health))
      throw new ServiceUnavailableException(
        'This server can call only the listed companies at the moment, so choose one of those.',
      );
    const id = `models-${actor.accountId}-${randomBytes(8).toString('hex')}`;
    try {
      return await this.client.models(address.base, key!, this.ticketFor(id, address).ticket);
    } catch (err) {
      if (err instanceof NotStarted) throw new HttpException(err.message, err.status);
      throw err;
    }
  }

  private ticketFor(runId: string, { host, base }: ModelAddress): { ticket?: string } {
    const { relayKey } = this.config.copilot;
    if (KNOWN_HOSTS.has(host) || !relayKey) return {};
    return { ticket: makeTicket(relayKey, runId, base) };
  }

  /**
   * Keeps every answer or detail and sends events on. A closed page does not stop the run, because the model
   * has been paid for. Only the person who started it can cancel it.
   */
  private async relay(
    run: CopilotRun,
    input: ExtractInput,
    abort: AbortController,
    res: Response,
  ): Promise<Outcome> {
    const outcome: Outcome = { state: 'failed' };
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(RUN_MS)]);
    const body = await this.client.extract(input, signal);
    if (abort.signal.aborted) return { state: 'cancelled' };
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    let ended = false;
    let cost: number | undefined;
    let warned = 0;
    try {
      for await (const line of lines(body)) {
        const event = parseEvent(line, input.request.task);
        if (!event || (input.modelKey && line.includes(input.modelKey))) {
          this.logger.warn(`Run ${input.request.runId} sent a line that was left out`);
          continue;
        }
        if (event.type === 'started') event.runId = input.request.runId;
        if (event.type === 'answer') {
          const { path, value, quote, page } = event as unknown as DraftedAnswer;
          const answer = { runId: input.request.runId, path, value, quote, page };
          event.proof = proveAnswer(this.config.signingKey, answer, event.quoteVerified === true);
          await this.keep(run, event, 'answers');
        }
        if (event.type === 'detail') {
          const { path, key, value, quote, page } = event as unknown as DraftedDetail;
          const detail = { runId: input.request.runId, path, key, value, quote, page };
          event.proof = proveDetail(this.config.signingKey, detail, event.quoteVerified === true);
          await this.keep(run, event, 'details');
        }
        if (event.type === 'review') await this.keep(run, event, 'reviews');
        if (event.type === 'publication') await this.keep(run, event, 'publication');
        if (event.type === 'warning') await this.warn(run, event, ++warned);
        if (event.type === 'started' && event.promptVersion !== run.promptVersion)
          await this.setPromptVersion(run, event.promptVersion as string);
        if (event.type === 'usage') {
          outcome.inputTokens = event.inputTokens as number;
          outcome.outputTokens = event.outputTokens as number;
          cost = (event.costUsd as number | null) ?? undefined;
        }
        if (event.type === 'done') outcome.state = 'done';
        ended ||= event.type === 'done' || (event.type === 'error' && event.fatal === true);
        await this.send(res, event, signal);
      }
    } catch {
      // The stream broke or the reader went away. The fault itself can hold request details.
      if (abort.signal.aborted) return { ...outcome, state: 'cancelled' };
    }
    if (!ended) {
      outcome.state = 'failed';
      await this.send(
        res,
        {
          type: 'error',
          code: 'internal',
          message: 'The run stopped early, but the answers that arrived are saved.',
          fatal: true,
        },
        signal,
      ).catch(() => undefined);
      return outcome;
    }
    // No usage event means no call was made, so nothing was spent.
    if (!input.modelKey) outcome.costUsd = cost ?? 0;
    return outcome;
  }

  private async send(res: Response, event: CopilotEvent, signal: AbortSignal): Promise<void> {
    if (res.destroyed || res.writableEnded) return;
    if (res.write(`${JSON.stringify(event)}\n`)) return;
    // Whichever comes first: room to write, or a reader who left.
    const stop = new AbortController();
    const either = AbortSignal.any([signal, stop.signal]);
    await Promise.race([
      once(res, 'drain', { signal: either }),
      once(res, 'close', { signal: either }),
    ]).finally(() => stop.abort());
  }

  private async keep(
    run: CopilotRun,
    event: CopilotEvent,
    field: Task | 'reviews' | 'publication',
  ): Promise<void> {
    const draft: Record<string, unknown> = { ...event };
    delete draft.type;
    await this.kept
      .updateOne(
        { _id: run._id },
        {
          $push: { [field]: draft },
          $setOnInsert: {
            accountId: run.accountId,
            entryId: run.entryId,
            expiresAt: new Date(Date.now() + KEEP_ANSWERS_MS),
          },
        },
        { upsert: true },
      )
      .maxTimeMS(TIME)
      .catch(() => this.logger.error(`Run ${run._id.toHexString()} could not keep a draft`));
  }

  private async warn(run: CopilotRun, event: CopilotEvent, number: number): Promise<void> {
    if (number > MAX_WARNINGS) return;
    const { code, document, page } = event;
    await this.runs
      .updateOne({ _id: run._id }, { $push: { warnings: { code, document, page } } })
      .maxTimeMS(TIME)
      .catch(() => this.logger.error(`Run ${run._id.toHexString()} could not keep a warning`));
  }

  /** Such as large@1.0.0. A details run has words of its own, whatever mode answers use. */
  private async setPromptVersion(run: CopilotRun, promptVersion: string): Promise<void> {
    await this.runs
      .updateOne({ _id: run._id }, { $set: { promptVersion } })
      .maxTimeMS(TIME)
      .catch(() => this.logger.error(`Run ${run._id.toHexString()} could not keep its version`));
  }

  /** The newest run of this person on this entry, with the answers or details it sent. */
  async latest(actor: Actor, shortid: string): Promise<LatestRunDto> {
    const { entryId } = await this.editable(actor, shortid);
    const accountId = new Types.ObjectId(actor.accountId);
    const run = await this.runs
      .findOne({ accountId, entryId })
      .sort({ startedAt: -1 })
      .maxTimeMS(TIME)
      .lean<CopilotRun>();
    if (!run) return { run: null };
    const kept = await this.kept
      .findOne({ _id: run._id, accountId })
      .maxTimeMS(TIME)
      .lean<CopilotAnswers>();
    // A run that a restart ended can no longer be running.
    const lost = run.state === 'running' && Date.now() - run.startedAt.getTime() > RUN_MS;
    const task = run.task ?? 'answers';
    return {
      run: {
        runId: run._id.toHexString(),
        task,
        state: lost ? 'failed' : run.state,
        model: run.model,
        ...(run.host ? { host: run.host } : {}),
        ...(run.promptVersion ? { promptVersion: run.promptVersion } : {}),
        startedAt: run.startedAt,
        warnings: explain(run.warnings ?? []),
        reviews: kept?.reviews ?? [],
        publication: kept?.publication ?? [],
        ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
        ...(kept ? { expiresAt: kept.expiresAt } : {}),
        ...(task === 'details'
          ? { details: kept?.details ?? [] }
          : { answers: kept?.answers ?? [] }),
      },
    };
  }

  /** Stops this person's run. Answers that arrived stay. */
  async cancel(actor: Actor): Promise<void> {
    const rows = await this.runs
      .find({ accountId: new Types.ObjectId(actor.accountId), state: 'running' })
      .select('_id')
      .limit(20)
      .maxTimeMS(TIME)
      .lean<Pick<CopilotRun, '_id'>[]>();
    for (const row of rows) this.active.get(row._id.toHexString())?.abort();
  }

  /** The entry, if this person may edit it. */
  private async editable(
    actor: Actor,
    shortid: string,
  ): Promise<{ entryId: Types.ObjectId; entry: Entry }> {
    const entry = await this.entries
      .findOne({ shortid })
      .select(
        'ownerId journalId locked purgedAt workingRevisionId publishedRevisionId withdrawn normalised sentAt',
      )
      .maxTimeMS(TIME)
      .lean()
      .exec();
    const missing = new NotFoundException('There is no entry with this id.');
    if (!entry) throw missing;
    const facts = {
      ownerId: entry.ownerId ? entry.ownerId.toString() : null,
      journalId: entry.journalId,
      locked: entry.locked,
      purged: Boolean(entry.purgedAt),
      removed: Boolean(entry.withdrawn),
      sent: Boolean(entry.sentAt ?? entry.publishedRevisionId),
    };
    if (!can(actor, 'entry.edit', facts)) {
      const isPublic = entry.publishedRevisionId && !entry.withdrawn && !facts.purged;
      if (can(actor, 'entry.readUnpublished', facts) || isPublic)
        throw new ForbiddenException('You cannot edit this entry.');
      throw missing;
    }
    return { entryId: entry._id, entry: entry as unknown as Entry };
  }

  /** The entry, if this person may edit it now. */
  private async target(actor: Actor, shortid: string): Promise<Target> {
    const { entry } = await this.editable(actor, shortid);
    const id = entry.workingRevisionId ?? entry.publishedRevisionId;
    const revision = id
      ? await this.revisions
          .findById(id)
          .select('state publication.title publication.pmcid publication.pmid publication.doi')
          .maxTimeMS(TIME)
          .lean()
          .exec()
      : null;
    if (revision && !EDITABLE_STATES.has(revision.state))
      throw new ConflictException('Take this entry back from review before you use Copilot.');
    const title = revision?.publication?.title?.slice(0, 1000);
    const known = (id: 'pmcid' | 'pmid' | 'doi'): string | undefined =>
      entry.normalised?.[id] || revision?.publication?.[id] || undefined;
    return {
      entryId: entry._id,
      title: title || undefined,
      pmcid: known('pmcid'),
      // The PMID first: only Europe PMC answers for it, and only Europe PMC has PMCIDs.
      identifier: known('pmid') ?? known('doi'),
    };
  }

  /** The open full text, or undefined when PDF files are used. */
  private async source(
    dto: RunCopilotDto,
    pdfs: StoredPdf[],
    target: Target,
  ): Promise<string | undefined> {
    if (dto.useOpenFullText !== 'true') {
      if (pdfs.length === 0) throw new BadRequestException('Add the PDF of the paper.');
      return undefined;
    }
    if (pdfs.length > 0)
      throw new BadRequestException('Use either the open full text or PDF files.');
    const text = await this.openText(target);
    if (Buffer.byteLength(text) > 4 * 1024 * 1024)
      throw new UnprocessableEntityException('The open full text is too long, please add the PDF.');
    return text;
  }

  /** Open full text. A PMCID that is looked up here serves this run and is not stored. */
  private async openText(target: Target): Promise<string> {
    const missing = new UnprocessableEntityException(
      'No open full text was found for this paper, please add the PDF.',
    );
    const down = new ServiceUnavailableException(
      'The open full text could not be fetched, so try again soon or add the PDF.',
    );
    const resolver = this.resolver;
    if (!resolver || !(target.pmcid ?? target.identifier)) throw missing;
    try {
      let pmcid = target.pmcid;
      let found: Resolved | null = null;
      if (!pmcid && target.identifier) {
        found = await resolver.resolve(target.identifier);
        pmcid = found?.normalised.pmcid;
        // Crossref knows no PubMed ids. An answer with neither may mean Europe PMC was away.
        if (found && !pmcid && !found.normalised.pmid)
          throw new UnprocessableEntityException(
            'No open full text was found or Europe PMC did not answer, so try again soon or add the PDF.',
          );
      }
      if (!pmcid) throw missing;
      const text = await resolver.fullText(pmcid);
      if (text?.trim()) return text;
      // The resolver gives null when there is none and also when it could not be fetched.
      found ??= await resolver.resolve(pmcid);
      throw found?.fullText ? down : missing;
    } catch (err) {
      if (err instanceof ServiceUnavailableException) throw down;
      throw err;
    }
  }

  /** Each built-in model has its own runs for each person. */
  private builtinRunsToday(accountId: Types.ObjectId, id: BuiltinId): Promise<number> {
    const since = new Date(`${dayOf(new Date())}T00:00:00Z`);
    return this.runs
      .countDocuments({ accountId, startedAt: { $gte: since }, ownKey: false, provider: id })
      .maxTimeMS(TIME)
      .exec();
  }

  private customRunsToday(accountId: Types.ObjectId): Promise<number> {
    const since = new Date(`${dayOf(new Date())}T00:00:00Z`);
    return this.runs
      .countDocuments({ accountId, startedAt: { $gte: since }, ownKey: true, provider: CUSTOM })
      .maxTimeMS(TIME)
      .exec();
  }

  /**
   * Writes the record first and counts after, so runs that start together all see each other and
   * the limit holds. A run over the limit removes its own record.
   */
  private async begin(
    actor: Actor,
    dto: RunCopilotDto,
    target: Target,
    health: CopilotHealth,
    own: ModelAddress | undefined,
    builtin: { id: BuiltinId; model: string } | undefined,
  ): Promise<CopilotRun> {
    const accountId = new Types.ObjectId(actor.accountId);
    const provider = own ? (providerOf(own.host) ?? CUSTOM) : builtin!.id;
    const custom = provider === CUSTOM;
    const run: CopilotRun = {
      _id: new Types.ObjectId(),
      accountId,
      entryId: target.entryId,
      task: dto.task ?? 'answers',
      provider,
      model: own ? dto.model! : builtin!.model,
      ...(own ? { host: own.host } : {}),
      ownKey: own !== undefined,
      promptVersion: health.promptVersion,
      state: 'running',
      consentVersion: dto.consentVersion,
      startedAt: new Date(),
    };
    await this.runs.create(run);
    const [running, today, customToday] = await Promise.all([
      this.runs
        .countDocuments({
          accountId,
          state: 'running',
          startedAt: { $gte: new Date(Date.now() - RUN_MS) },
        })
        .maxTimeMS(TIME),
      builtin ? this.builtinRunsToday(accountId, builtin.id) : 0,
      custom ? this.customRunsToday(accountId) : 0,
    ]).catch(async (err: unknown) => {
      await this.runs.deleteOne({ _id: run._id }).maxTimeMS(TIME);
      throw err;
    });
    const over = today > this.config.copilot.dailyRunsPerUser || customToday > MAX_CUSTOM_RUNS;
    if (running > 1 || over) {
      await this.runs.deleteOne({ _id: run._id }).maxTimeMS(TIME);
      if (running > 1) throw new ConflictException('You already have a run in progress.');
      throw new HttpException(
        custom
          ? 'You have used your runs on your own addresses for today, so try again tomorrow.'
          : usedMessage(BUILTINS[builtin!.id].provider),
        429,
      );
    }
    return run;
  }

  private async finish(
    run: CopilotRun,
    day: string,
    reserved: number,
    outcome: Outcome,
  ): Promise<void> {
    const { state, inputTokens, outputTokens, costUsd } = outcome;
    try {
      // Without a known cost the whole reservation stays, because a call may have been billed.
      if (reserved > 0 && costUsd !== undefined) await this.spend.correct(day, reserved, costUsd);
      if (outcome.notStarted) {
        await this.runs.deleteOne({ _id: run._id }).maxTimeMS(TIME);
        return;
      }
      await this.runs
        .updateOne(
          { _id: run._id },
          {
            $set: {
              state,
              finishedAt: new Date(),
              ...(inputTokens === undefined ? {} : { inputTokens }),
              ...(outputTokens === undefined ? {} : { outputTokens }),
              ...(costUsd === undefined || run.ownKey ? {} : { costUsd }),
            },
          },
        )
        .maxTimeMS(TIME);
    } catch (err) {
      this.logger.error(`Run ${run._id.toHexString()} could not be closed (${errorName(err)})`);
    }
  }
}

const offMessage = (name: string): string =>
  `${name} is off at the moment, but you can choose the other model or your own key.`;
const usedMessage = (name: string): string =>
  `You have used your runs on ${name} for today, but you can choose the other model or your own key.`;
const budgetMessage = (name: string): string =>
  `The daily budget for ${name} is used up until midnight UTC, but you can choose the other model or your own key.`;

const errorName = (err: unknown): string => (err instanceof Error ? err.name : 'unknown');
