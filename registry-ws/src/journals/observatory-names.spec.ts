import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ASSET_DIR, readJournalList } from './journal-list';
import { readObservatoryNames } from './observatory-names';
import { REGISTRY_JOURNALS } from './registry-journals';

describe('observatory names', () => {
  const names = readObservatoryNames();

  it('covers exactly the journals that are in the Observatory', () => {
    const listed = readJournalList().rows.filter((r) => r.inObservatory);
    expect([...names.keys()].sort()).toEqual(listed.map((r) => r._id).sort());
    for (const row of listed)
      expect([row.name, row.abbreviation, ...row.aliases]).toContain(names.get(row._id));
  });

  it('holds the journals that use the Registry', () => {
    expect(REGISTRY_JOURNALS.map((id) => names.get(id))).toEqual([
      'GigaScience',
      'GigaByte (Hong Kong, China)',
    ]);
  });

  it('refuses a file that was changed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'names-'));
    try {
      cpSync(ASSET_DIR, dir, { recursive: true });
      writeFileSync(join(dir, 'observatory-names.v2026-11-30.json'), '{}');
      expect(() => readObservatoryNames(dir)).toThrow('do not match');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
