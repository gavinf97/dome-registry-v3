import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import type { Model } from 'mongoose';
import { randomToken, sha256, sign, verify } from '../common/signing';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { ApiToken, API_TOKEN_MODEL } from '../models';
import type { Actor } from '../permissions/permissions';
import { AuditLog } from '../seams';
import type { TokenDto } from './dto';

const TOKEN = /^drs_[A-Za-z0-9_-]{43}$/;
const MAX_LIVE = 5;
const DAY = 86_400_000;
const TOUCH_MS = 5 * 60_000;

const signed = (t: Omit<ApiToken, 'signature' | 'name' | 'lastUsedAt' | 'revokedAt'>) => ({
  id: String(t._id),
  accountId: String(t.accountId),
  tokenHash: t.tokenHash,
  scope: t.scope,
  createdAt: t.createdAt,
  expiresAt: t.expiresAt,
});

@Injectable()
export class TokensService {
  private readonly logger = new Logger(TokensService.name);

  constructor(
    @InjectModel(API_TOKEN_MODEL) private readonly tokens: Model<ApiToken>,
    private readonly audit: AuditLog,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The owner of a live token with a valid signature, or null. */
  async check(token: string): Promise<Types.ObjectId | null> {
    if (!TOKEN.test(token)) return null;
    const row = await this.tokens
      .findOne({ tokenHash: sha256(token) })
      .lean<ApiToken>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    if (!row) return null;
    if (
      row.scope !== 'drafts' ||
      !(row.expiresAt instanceof Date) ||
      !verify(this.config.signingKey, 'api-token', signed(row), row.signature)
    ) {
      this.logger.warn('An API token row with a bad signature was ignored');
      return null;
    }
    const now = Date.now();
    if (row.revokedAt || row.expiresAt.getTime() <= now) return null;
    if (now - (row.lastUsedAt?.getTime() ?? 0) > TOUCH_MS)
      await this.tokens
        .updateOne({ _id: row._id }, { $set: { lastUsedAt: new Date(now) } })
        .maxTimeMS(this.config.mongo.maxTimeMs);
    return row.accountId;
  }

  async list(actor: Actor): Promise<TokenDto[]> {
    const rows = await this.tokens
      .find(this.live(actor))
      .select({ name: 1, expiresAt: 1, lastUsedAt: 1 })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean<ApiToken[]>()
      .maxTimeMS(this.config.mongo.maxTimeMs);
    return rows.map(view);
  }

  /** The only time the token is returned. */
  async create(actor: Actor, name: string, days: number): Promise<TokenDto & { token: string }> {
    const full = new ConflictException(
      `You can have ${MAX_LIVE} tokens. Delete one before you make another.`,
    );
    if ((await this.countLive(actor)) >= MAX_LIVE) throw full;
    const token = `drs_${randomToken(32)}`;
    const createdAt = new Date();
    const row = {
      _id: new Types.ObjectId(),
      accountId: new Types.ObjectId(actor.accountId),
      tokenHash: sha256(token),
      scope: 'drafts' as const,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + days * DAY),
    };
    await this.tokens.create({
      ...row,
      name,
      signature: sign(this.config.signingKey, 'api-token', signed(row)),
    });
    // Two requests at once can both pass the first count.
    if ((await this.countLive(actor)) > MAX_LIVE) {
      await this.tokens.deleteOne({ _id: row._id }).maxTimeMS(this.config.mongo.maxTimeMs);
      throw full;
    }
    await this.record(actor, 'account.token_created', row._id);
    return { ...view({ ...row, name }), token };
  }

  async remove(actor: Actor, id: string): Promise<void> {
    const result = await this.tokens
      .deleteOne({ _id: id, accountId: actor.accountId })
      .maxTimeMS(this.config.mongo.maxTimeMs);
    if (result.deletedCount !== 1)
      throw new NotFoundException('This token was not found and may already be deleted.');
    await this.record(actor, 'account.token_deleted', new Types.ObjectId(id));
  }

  private live(actor: Actor) {
    return {
      accountId: new Types.ObjectId(actor.accountId),
      expiresAt: { $gt: new Date() },
      revokedAt: { $exists: false },
    };
  }

  private countLive(actor: Actor): Promise<number> {
    return this.tokens
      .countDocuments(this.live(actor))
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .exec();
  }

  private record(actor: Actor, action: string, tokenId: Types.ObjectId): Promise<void> {
    return this.audit.append({
      stream: `account:${actor.accountId}`,
      actor,
      actorRole: 'owner',
      action,
      detail: { tokenId: String(tokenId) },
      isPublic: false,
    });
  }
}

const view = (t: Pick<ApiToken, '_id' | 'name' | 'expiresAt' | 'lastUsedAt'>): TokenDto => ({
  id: String(t._id),
  name: t.name,
  expiresAt: t.expiresAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
});
