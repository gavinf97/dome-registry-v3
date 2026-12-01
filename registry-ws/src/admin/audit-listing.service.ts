import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { AUDIT_MODEL, AuditEvent, ENTRY_MODEL, Entry } from '../models';
import { SHORTID } from '../review/scope';
import { TrailEvent, TrailView } from '../review/trail';
import { AuditLog } from '../seams';
import { AdminAuditQueryDto, AuditPageDto } from './dto';

const VERIFY_AT_ONCE = 5;
const ENTRY_STREAM = /^[0-9a-f]{24}$/;

export type RecentEvent = TrailEvent & { stream: string; entry?: string };

const DAY_MS = 86_400_000;

/** A day stands for all of it, so the last day is included. */
function between(from?: string, to?: string): { $gte?: Date; $lt?: Date; $lte?: Date } {
  const isDay = to?.length === 10;
  return {
    ...(from ? { $gte: new Date(from) } : {}),
    ...(to && isDay ? { $lt: new Date(new Date(to).getTime() + DAY_MS) } : {}),
    ...(to && !isDay ? { $lte: new Date(to) } : {}),
  };
}

/** Events across streams, newest first. Each stream on the page is verified by the audit service. */
@Injectable()
export class AuditListing {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(AUDIT_MODEL) private readonly events: Model<AuditEvent>,
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    private readonly audit: AuditLog,
    private readonly trail: TrailView,
  ) {}

  async list(query: AdminAuditQueryDto): Promise<AuditPageDto> {
    const { skip, limit } = query;
    const { maxTimeMs } = this.config.mongo;
    const filter: FilterQuery<AuditEvent> = {};
    if (query.stream) filter.stream = await this.streamId(query.stream);
    if (query.actor) filter.actorId = new Types.ObjectId(query.actor);
    if (query.action) filter.action = query.action;
    if (query.from || query.to) filter.at = between(query.from, query.to);
    const [rows, total] = await Promise.all([
      this.events
        .find(filter)
        .sort({ _id: -1 })
        .skip(skip)
        .limit(limit)
        .maxTimeMS(maxTimeMs)
        .lean<AuditEvent[]>(),
      this.events.countDocuments(filter).maxTimeMS(maxTimeMs),
    ]);
    const [intact, items] = await Promise.all([
      this.verify([...new Set(rows.map((row) => row.stream))]),
      this.views(rows),
    ]);
    return {
      items: items.map((item) => ({ ...item, intact: intact.get(item.stream) ?? false })),
      total,
      skip,
      limit,
    };
  }

  /** The newest events of every stream, or of one person. The chains are not checked here. */
  async recent(limit: number, actorId?: Types.ObjectId): Promise<RecentEvent[]> {
    const rows = await this.events
      .find(actorId ? { actorId } : {})
      .sort({ _id: -1 })
      .limit(limit)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<AuditEvent[]>();
    return this.views(rows);
  }

  private async views(rows: AuditEvent[]): Promise<RecentEvent[]> {
    const [shortids, views] = await Promise.all([
      this.shortids([...new Set(rows.map((row) => row.stream))]),
      this.trail.events(rows),
    ]);
    return rows.map(({ stream }, i) => {
      const entry = shortids.get(stream);
      return { ...views[i]!, stream, ...(entry ? { entry } : {}) };
    });
  }

  /** A short id works as well as a stream name. */
  private async streamId(stream: string): Promise<string> {
    if (!SHORTID.test(stream)) return stream;
    const entry = await this.entries
      .findOne({ shortid: stream }, { _id: 1 })
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Pick<Entry, '_id'>>();
    return entry ? String(entry._id) : stream;
  }

  private async verify(streams: string[]): Promise<Map<string, boolean>> {
    const result = new Map<string, boolean>();
    for (let i = 0; i < streams.length; i += VERIFY_AT_ONCE)
      await Promise.all(
        streams.slice(i, i + VERIFY_AT_ONCE).map(async (stream) => {
          result.set(stream, (await this.audit.read(stream, { publicOnly: false })).intact);
        }),
      );
    return result;
  }

  private async shortids(streams: string[]): Promise<Map<string, string>> {
    const ids = streams.filter((s) => ENTRY_STREAM.test(s)).map((s) => new Types.ObjectId(s));
    if (ids.length === 0) return new Map();
    const rows = await this.entries
      .find({ _id: { $in: ids } }, { shortid: 1 })
      .limit(ids.length)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Pick<Entry, '_id' | 'shortid'>[]>();
    return new Map(rows.map((row) => [String(row._id), row.shortid]));
  }
}
