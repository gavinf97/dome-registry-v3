import { Body, Controller, Get, Global, Module, Post } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AccountsModule } from '../../accounts/accounts.module';
import type { AccountDto, MeDto } from '../../accounts/dto';
import { APP_CONFIG, AppConfig } from '../../config/configuration';
import { ConfigModule } from '../../config/config.module';
import { DatabaseModule } from '../../database/database.module';
import type { Actor } from '../../permissions/permissions';
import {
  Alerts,
  AuditInput,
  AuditLog,
  CurrentActor,
  JournalDirectory,
  OwnershipTransfer,
} from '../../seams';
import { setupApp } from '../../setup';
import { AuthModule } from '../auth.module';
import { FakeIssuer } from './fake-issuer';
import { ORIGIN } from './test-config';

/** Stands in for the other features and remembers what it was asked. */
export class Seams {
  audit: AuditInput[] = [];
  auditFails = false;
  mail: { to: string; link: string; key: string }[] = [];
  toAdmins: { template: string; data: Record<string, string>; key: string }[] = [];
  grants = new Map<string, string[]>();
  grantsFail = false;
  transfers: object[] = [];

  reset(): void {
    this.transfers = [];
    this.audit = [];
    this.auditFails = false;
    this.mail = [];
    this.toAdmins = [];
    this.grants.clear();
    this.grantsFail = false;
  }
}

@Controller('probe')
class ProbeController {
  @Get() read(@CurrentActor() actor: Actor | null) {
    return { actor };
  }
  @Post() write(@CurrentActor() actor: Actor | null, @Body() body: unknown) {
    return { actor, body };
  }
}

export async function startApp(
  config: AppConfig,
  seams: Seams,
): Promise<{ app: NestExpressApplication; db: Connection }> {
  @Global()
  @Module({
    providers: [
      {
        provide: AuditLog,
        useValue: {
          append: (input: AuditInput) => {
            if (seams.auditFails) return Promise.reject(new Error('audit is down'));
            seams.audit.push(input);
            return Promise.resolve();
          },
        },
      },
      {
        provide: Alerts,
        useValue: {
          confirmation: (to: string, link: string, key: string) => {
            seams.mail.push({ to, link, key });
            return Promise.resolve();
          },
          toAdmins: (template: string, data: Record<string, string>, key: string) => {
            seams.toAdmins.push({ template, data, key });
            return Promise.resolve();
          },
        },
      },
      {
        provide: OwnershipTransfer,
        useValue: {
          transfer: (_actor: Actor, shortid: string, input: object) => {
            seams.transfers.push({ shortid, ...input });
            return Promise.resolve({});
          },
        },
      },
      {
        provide: JournalDirectory,
        useValue: {
          grantsFor: (id: Types.ObjectId) =>
            seams.grantsFail
              ? Promise.reject(new Error('journals are down'))
              : Promise.resolve(seams.grants.get(String(id)) ?? []),
          curators: () => Promise.resolve(seams.grants),
          names: (ids: string[]) =>
            Promise.resolve(new Map(ids.map((id) => [id, `Journal ${id}`]))),
        },
      },
    ],
    exports: [AuditLog, Alerts, JournalDirectory, OwnershipTransfer],
  })
  class SeamsModule {}

  @Module({
    imports: [ConfigModule, DatabaseModule, SeamsModule, AccountsModule, AuthModule],
    controllers: [ProbeController],
  })
  class TestModule {}

  const module = await Test.createTestingModule({ imports: [TestModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  const app = module.createNestApplication<NestExpressApplication>({ logger: false });
  setupApp(app);
  await app.init();
  const { getConnectionToken } = await import('@nestjs/mongoose');
  return { app, db: app.get<Connection>(getConnectionToken()) };
}

/** A person in a browser: keeps cookies and sends what a browser sends. */
export class Browser {
  cookies = new Map<string, string>();
  csrf = '';

  constructor(private readonly app: NestExpressApplication) {}

  private send(test: request.Test): request.Test {
    if (this.cookies.size)
      void test.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    void test.on('response', (res: request.Response) => {
      const set = (res.headers['set-cookie'] ?? []) as unknown as string[];
      for (const line of set) {
        const [pair] = line.split(';');
        const at = pair!.indexOf('=');
        const value = pair!.slice(at + 1);
        if (value === '') this.cookies.delete(pair!.slice(0, at));
        else this.cookies.set(pair!.slice(0, at), value);
      }
    });
    return test;
  }

  private agent() {
    return request(this.app.getHttpServer());
  }

  get(path: string): request.Test {
    return this.send(this.agent().get(path));
  }
  /** A link followed from a page on this site. */
  follow(path: string): request.Test {
    return this.get(path).set('Sec-Fetch-Site', 'same-origin');
  }
  write(method: 'post' | 'patch' | 'delete', path: string, body?: object): request.Test {
    return this.send(this.agent()[method](path))
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', this.csrf)
      .send(body);
  }

  async me(): Promise<MeDto> {
    const me = (await this.get('/api/auth/me').expect(200)).body as MeDto;
    this.csrf = me.csrfToken ?? '';
    return me;
  }

  /** The signed-in account. Fails the test when nobody is signed in. */
  async account(): Promise<AccountDto> {
    const { account } = await this.me();
    if (!account) throw new Error('Nobody is signed in');
    return account;
  }

  /** Who the server thinks is asking. */
  async actor(): Promise<Actor | null> {
    return ((await this.get('/api/probe').expect(200)).body as { actor: Actor | null }).actor;
  }

  /** The whole flow up to the callback. Returns the page shown at the end. */
  async signIn(
    issuer: FakeIssuer,
    claims: { sub: string } & Record<string, unknown>,
    options: { provider?: string; returnTo?: string; link?: boolean } = {},
  ): Promise<string> {
    const { provider = 'keycloak', returnTo, link } = options;
    const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
    const start = await this.follow(
      `/api/auth/${link ? 'link' : 'login'}/${provider}${query}`,
    ).expect(302);
    const url = start.headers.location!;
    if (!url.startsWith('http')) return url;
    const back = issuer.approve(url, claims);
    const done = await this.get(back.pathname + back.search).expect(302);
    await this.me();
    return done.headers.location!;
  }
}
