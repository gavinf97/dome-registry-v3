import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, Types } from 'mongoose';
import { randomToken, sha256, sign, verify } from '../common/signing';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { Session, SESSION_MODEL } from '../models';
import { SessionInfo } from './auth.types';
import { csrfTokenFor } from './csrf';

const COOKIE_VALUE = /^[A-Za-z0-9_-]{43}$/;

/** What the signature covers. Every field that gives authority is in here. */
const signed = (s: Omit<Session, 'signature'>) => ({
  id: s._id,
  accountId: String(s.accountId),
  issuer: s.identity?.issuer,
  subject: s.identity?.subject,
  csrfHash: s.csrfHash,
  createdAt: s.createdAt,
  expiresAt: s.expiresAt,
});

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    @InjectModel(SESSION_MODEL) private readonly sessions: Model<Session>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Always a new value. Returns it once, for the cookie. */
  async create(
    accountId: Types.ObjectId,
    identity: { issuer: string; subject: string },
  ): Promise<{ value: string; expiresAt: Date }> {
    const value = randomToken(32);
    const createdAt = new Date();
    const row = {
      _id: sha256(value),
      accountId,
      identity: { issuer: identity.issuer, subject: identity.subject },
      csrfHash: sha256(csrfTokenFor(this.config.sessionKey, value)),
      createdAt,
      expiresAt: new Date(createdAt.getTime() + this.config.sessionHours * 3_600_000),
    };
    await this.sessions.create({
      ...row,
      signature: sign(this.config.signingKey, 'session', signed(row)),
    });
    return { value, expiresAt: row.expiresAt };
  }

  /** The session, or null when it is unknown, expired or not signed by us. */
  async find(cookieValue: string | undefined): Promise<SessionInfo | null> {
    if (!cookieValue || !COOKIE_VALUE.test(cookieValue)) return null;
    const row = await this.sessions
      .findById(sha256(cookieValue))
      .lean<Session>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    if (!row) return null;
    const valid =
      row.createdAt instanceof Date &&
      row.expiresAt instanceof Date &&
      verify(this.config.signingKey, 'session', signed(row), row.signature);
    if (!valid) {
      this.logger.warn('A session row with a bad signature was ignored');
      return null;
    }
    if (row.expiresAt.getTime() <= Date.now()) return null;
    return {
      id: row._id,
      accountId: row.accountId,
      identity: row.identity,
      csrfHash: row.csrfHash,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    };
  }

  async end(cookieValue: string | undefined): Promise<void> {
    if (!cookieValue || !COOKIE_VALUE.test(cookieValue)) return;
    await this.sessions
      .deleteOne({ _id: sha256(cookieValue) })
      .maxTimeMS(this.config.mongo.maxTimeMs);
  }
}
