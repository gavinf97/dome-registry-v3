import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { AuditEvent, REVISION_MODEL, Revision } from '../models';
import { People } from '../seams';

export interface TrailEvent {
  seq: number;
  at: Date;
  actor: { id: string; name: string; orcid?: string } | null;
  role: string;
  action: string;
  version?: number;
  changedFields: string[];
  reason?: string;
  scoreBefore?: number;
  scoreAfter?: number;
  detail?: Record<string, unknown>;
}

/** Turns stored audit events into the form a reviewer or admin reads. */
@Injectable()
export class TrailView {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    private readonly people: People,
  ) {}

  async events(events: AuditEvent[]): Promise<TrailEvent[]> {
    const revisionIds = [
      ...new Set(events.flatMap((e) => (e.revisionId ? [String(e.revisionId)] : []))),
    ].map((id) => new Types.ObjectId(id));
    const [names, revisions] = await Promise.all([
      this.people.publicNames(events.map((event) => event.actorId)),
      revisionIds.length
        ? this.revisions
            .find({ _id: { $in: revisionIds } }, { versionNumber: 1 })
            .limit(revisionIds.length)
            .maxTimeMS(this.config.mongo.maxTimeMs)
            .lean<Pick<Revision, '_id' | 'versionNumber'>[]>()
        : [],
    ]);
    const versions = new Map(revisions.map((r) => [String(r._id), r.versionNumber]));
    return events.map((event) => {
      const version = event.revisionId && versions.get(String(event.revisionId));
      return {
        seq: event.seq,
        at: event.at,
        actor: event.actorId ? (names.get(String(event.actorId)) ?? null) : null,
        role: event.actorRole,
        action: event.action,
        ...(version ? { version } : {}),
        changedFields: event.changedFields ?? [],
        ...(event.reason === undefined ? {} : { reason: event.reason }),
        ...(event.scoreBefore === undefined ? {} : { scoreBefore: event.scoreBefore }),
        ...(event.scoreAfter === undefined ? {} : { scoreAfter: event.scoreAfter }),
        ...(event.detail === undefined ? {} : { detail: event.detail }),
      };
    });
  }
}
