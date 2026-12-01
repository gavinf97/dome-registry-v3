import { Types } from 'mongoose';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../config/configuration';
import { decide } from '../entries/draft-rules';
import { answerView } from '../entries/entry-views';

describe('the host of an own model', () => {
  const run = { _id: new Types.ObjectId(), model: 'org/m', promptVersion: 'p' };
  const draft = (host?: string) => {
    const runId = String(run._id);
    const result = decide(
      {
        origin: { source: 'copilot', runId },
        isSame: false,
        isEmpty: false,
        wasEmpty: true,
        prove: () => ({ quoteVerified: false }),
      },
      undefined,
      {
        actorId: new Types.ObjectId(),
        editor: 'owner',
        runs: new Map([[runId, { ...run, ...(host ? { host } : {}) }]]),
        now: new Date(),
        proofKey: 'k'.repeat(64),
      },
    );
    if (!('provenance' in result) || !result.provenance) throw new Error('refused');
    return result.provenance;
  };

  it('is kept with the answer and shown', () => {
    expect(draft('llm.example.org')).toMatchObject({ host: 'llm.example.org', model: 'org/m' });
    expect(answerView(draft('llm.example.org')).host).toBe('llm.example.org');
  });

  it('is missing with the default model', () => {
    expect(draft()).not.toHaveProperty('host');
    expect(answerView(draft()).host).toBeUndefined();
  });
});

describe('the key that signs tickets', () => {
  const load = (relayKey?: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'registry-secrets-'));
    for (const name of ['session_key', 'signing_key'])
      writeFileSync(join(dir, name), 'a'.repeat(64));
    if (relayKey !== undefined) writeFileSync(join(dir, 'relay_key'), relayKey);
    return loadConfig({
      REGISTRY_SECRETS_DIR: dir,
      REGISTRY_DB_URI: 'mongodb://mongo:27017',
      REGISTRY_DB_NAME: 'dome_registry_v3_dev',
      REGISTRY_PUBLIC_ORIGIN: 'http://localhost:8180',
      // What compose sends when .env says nothing.
      REGISTRY_MAIL_USER: '',
      REGISTRY_MAIL_FROM: '',
      REGISTRY_MAIL_PORT: '',
      REGISTRY_ADMIN_MAILBOX: '',
    });
  };

  it('may be missing or empty', () => {
    expect(load().copilot.relayKey).toBeUndefined();
    expect(load('').copilot.relayKey).toBeUndefined();
    expect(load().mail).toMatchObject({ user: undefined, port: 1025 });
    expect(load().mail.from).toContain('@');
  });

  it('is read when it is long enough, and stops the start when it is not', () => {
    expect(load('r'.repeat(64)).copilot.relayKey).toBe('r'.repeat(64));
    expect(() => load('short')).toThrow('relay_key');
  });
});
