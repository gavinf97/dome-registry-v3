import { assertAllowedDatabase, assertSafeUri } from './database-name';

describe('database guard', () => {
  it.each(['dome_registry_v3_dev', 'dome_registry_v3_test'])('accepts %s', (name) => {
    expect(assertAllowedDatabase(name)).toBe(name);
  });

  it.each([
    'dome',
    'DOME',
    'dome_observatory',
    'dome_registry',
    'dome_registry_v3',
    'dome_registry_v3_prod',
    'DOME_REGISTRY_V3_TEST',
    ' dome_registry_v3_test',
    'dome_registry_v3_test ',
    'dome_registry_v3_test\n',
    'admin',
    'local',
    '',
    undefined,
    null,
    ['dome_registry_v3_test'],
  ])('refuses %p', (name) => {
    expect(() => assertAllowedDatabase(name)).toThrow('may open');
  });

  it('accepts a host with options', () => {
    expect(assertSafeUri('mongodb://mongo:27017')).toBe('mongodb://mongo:27017');
    expect(assertSafeUri('mongodb://mongo:27017/?maxPoolSize=5')).toContain('maxPoolSize');
  });

  it.each([
    'mongodb://host:27017/dome',
    'mongodb://host:27017/dome?x=1',
    'mongodb://host:27017/dome_registry_v3_test',
    'mongodb://a:27017,b:27017',
    'mongodb+srv://host',
    'http://host',
    '',
  ])('refuses the URI %p', (uri) => {
    expect(() => assertSafeUri(uri)).toThrow('REGISTRY_DB_URI');
  });

  it('does not repeat the URI in its error', () => {
    const uri = `mongodb://${'someone:example-pass'}@host:27017/dome`;
    try {
      assertSafeUri(uri);
    } catch (err) {
      expect(String(err)).not.toContain('example-pass');
    }
    expect.assertions(1);
  });
});
