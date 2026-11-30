import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';

interface Grant {
  clientId: string;
  redirectUri: string;
  nonce: string | null;
  challenge: string | null;
  claims: Record<string, unknown>;
}

const b64 = (v: unknown): string => Buffer.from(JSON.stringify(v)).toString('base64url');

/** A small OpenID provider on the loopback address. Faults are set by the test. */
export class FakeIssuer {
  readonly clientId = 'registry-test';
  readonly clientSecret = 'not-a-real-value';
  issuer = '';
  requests: string[] = [];
  /** Changes the ID token before it is signed. */
  tamper: (claims: Record<string, unknown>) => Record<string, unknown> = (c) => c;
  algorithm: 'RS256' | 'none' | 'wrong-key' = 'RS256';
  userInfo: Record<string, unknown> = {};
  down = false;
  private server!: Server;
  private readonly codes = new Map<string, Grant>();
  private readonly keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  private readonly otherKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });

  async start(): Promise<this> {
    this.server = createServer((req, res) => {
      void this.handle(req).then(([status, body]) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      });
    });
    await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done));
    this.issuer = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((done) => this.server.close(() => done()));
  }

  reset(): void {
    this.tamper = (c) => c;
    this.algorithm = 'RS256';
    this.userInfo = {};
    this.down = false;
  }

  /** What happens after the person signs in at the provider. Returns the callback address. */
  approve(authorizationUrl: string, claims: { sub: string } & Record<string, unknown>): URL {
    const p = new URL(authorizationUrl).searchParams;
    const code = randomBytes(16).toString('hex');
    this.codes.set(code, {
      clientId: p.get('client_id')!,
      redirectUri: p.get('redirect_uri')!,
      nonce: p.get('nonce'),
      challenge: p.get('code_challenge'),
      claims,
    });
    this.userInfo = claims;
    const back = new URL(p.get('redirect_uri')!);
    back.searchParams.set('code', code);
    back.searchParams.set('state', p.get('state')!);
    return back;
  }

  private async handle(req: IncomingMessage): Promise<[number, unknown]> {
    const path = new URL(req.url!, this.issuer).pathname;
    this.requests.push(path);
    if (this.down) return [503, {}];
    if (path === '/.well-known/openid-configuration')
      return [
        200,
        {
          issuer: this.issuer,
          authorization_endpoint: `${this.issuer}/authorize`,
          token_endpoint: `${this.issuer}/token`,
          jwks_uri: `${this.issuer}/jwks`,
          userinfo_endpoint: `${this.issuer}/userinfo`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256', 'none'],
        },
      ];
    if (path === '/jwks')
      return [
        200,
        {
          keys: [
            {
              ...this.keys.publicKey.export({ format: 'jwk' }),
              kid: 'k1',
              use: 'sig',
              alg: 'RS256',
            },
          ],
        },
      ];
    if (path === '/userinfo') return [200, this.userInfo];
    if (path === '/token') return this.token(req);
    return [404, {}];
  }

  private async token(req: IncomingMessage): Promise<[number, unknown]> {
    let body = '';
    for await (const chunk of req) body += String(chunk);
    const form = new URLSearchParams(body);
    const grant = this.codes.get(form.get('code') ?? '');
    this.codes.delete(form.get('code') ?? '');
    const verifier = form.get('code_verifier');
    const pkce =
      !grant?.challenge ||
      (verifier && createHash('sha256').update(verifier).digest('base64url') === grant.challenge);
    if (
      !grant ||
      !pkce ||
      form.get('client_secret') !== this.clientSecret ||
      form.get('redirect_uri') !== grant.redirectUri
    )
      return [400, { error: 'invalid_grant' }];
    const now = Math.floor(Date.now() / 1000);
    const claims = this.tamper({
      iss: this.issuer,
      aud: grant.clientId,
      iat: now,
      exp: now + 300,
      nonce: grant.nonce ?? undefined,
      ...grant.claims,
    });
    return [200, { access_token: 'access', token_type: 'Bearer', id_token: this.jwt(claims) }];
  }

  private jwt(claims: Record<string, unknown>): string {
    const alg = this.algorithm === 'none' ? 'none' : 'RS256';
    const input = `${b64({ alg, kid: 'k1' })}.${b64(claims)}`;
    if (alg === 'none') return `${input}.`;
    const key = this.algorithm === 'wrong-key' ? this.otherKeys.privateKey : this.keys.privateKey;
    return `${input}.${createSign('RSA-SHA256').update(input).sign(key, 'base64url')}`;
  }
}
