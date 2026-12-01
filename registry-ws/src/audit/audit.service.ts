import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { AUDIT_MODEL } from '../models';
import type { AuditEvent } from '../models';
import { AuditInput, AuditLog } from '../seams';
import { isChainIntact, plain, sealEvent, UnsealedEvent } from './chain';

const DUPLICATE_KEY = 11000;
const MAX_ATTEMPTS = 25;
const MAX_EVENTS = 20_000;
const MAX_REMEMBERED = 5_000;

interface Head {
  seq: number;
  hash: string;
}

/** Appends to and verifies the hash chain of each stream. */
@Injectable()
export class AuditService extends AuditLog {
  private readonly logger = new Logger(AuditService.name);
  /** The newest event this process has seen for each stream. Shows a chain cut short since then. */
  private readonly heads = new Map<string, Head>();

  constructor(
    @InjectModel(AUDIT_MODEL) private readonly events: Model<AuditEvent>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    super();
  }

  async append(input: AuditInput): Promise<void> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const event = this.next(input, await this.last(input.stream));
      const hash = sealEvent(this.config.signingKey, event);
      try {
        await this.events.create({ _id: new Types.ObjectId(), ...event, hash });
        this.remember(input.stream, { seq: event.seq, hash });
        return;
      } catch (err) {
        if ((err as { code?: unknown }).code !== DUPLICATE_KEY) throw err;
        await new Promise((done) => setTimeout(done, Math.random() * 5 * (attempt + 1)));
      }
    }
    throw new ServiceUnavailableException('The change could not be recorded, please try again.');
  }

  async read(
    stream: string,
    options: { publicOnly: boolean },
  ): Promise<{ events: AuditEvent[]; intact: boolean }> {
    // Taken before the query, so an event appended meanwhile is not reported as missing.
    const head = this.heads.get(stream);
    const events = await this.events
      .find({ stream })
      .sort({ seq: 1 })
      .limit(MAX_EVENTS)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<AuditEvent[]>();
    const intact =
      isChainIntact(this.config.signingKey, events) &&
      (!head || events[head.seq - 1]?.hash === head.hash);
    if (!intact) this.logger.error(`The trail of stream ${stream} does not verify.`);
    const last = events.at(-1);
    if (intact && last) this.remember(stream, last);
    return { events: options.publicOnly ? events.filter((e) => e.isPublic) : events, intact };
  }

  private next(input: AuditInput, last: Head | null): UnsealedEvent {
    return {
      stream: input.stream,
      seq: (last?.seq ?? 0) + 1,
      at: new Date(),
      actorId: input.actor ? new Types.ObjectId(input.actor.accountId) : null,
      actorRole: input.actorRole,
      viaToken: input.actor?.viaToken || undefined,
      action: input.action,
      revisionId: input.revisionId,
      changedFields: [...(input.changedFields ?? [])],
      reason: input.reason || undefined,
      scoreBefore: input.scoreBefore,
      scoreAfter: input.scoreAfter,
      detail: plain(input.detail) as Record<string, unknown> | undefined,
      isPublic: input.isPublic,
      previousHash: last?.hash ?? '',
    };
  }

  private last(stream: string): Promise<Head | null> {
    return this.events
      .findOne({ stream }, { seq: 1, hash: 1 })
      .sort({ seq: -1 })
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Head>();
  }

  private remember(stream: string, { seq, hash }: Head): void {
    const known = this.heads.get(stream);
    if (known && known.seq >= seq) return;
    this.heads.delete(stream);
    this.heads.set(stream, { seq, hash });
    const oldest = this.heads.keys().next().value;
    if (this.heads.size > MAX_REMEMBERED && oldest !== undefined) this.heads.delete(oldest);
  }
}
