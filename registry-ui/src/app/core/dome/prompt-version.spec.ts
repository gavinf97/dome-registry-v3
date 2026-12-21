import { isVersion, parsePromptVersion, promptVersionText } from './prompt-version';

describe('parsePromptVersion', () => {
  it.each([
    ['large@1.0.0', { id: 'large', label: 'Large model', version: '1.0.0' }],
    ['small@1.2.3', { id: 'small', label: 'Small model', version: '1.2.3' }],
    ['short-context@1.0.0', { id: 'short-context', label: 'Short context', version: '1.0.0' }],
    ['details@2.0.0-rc.1', { id: 'details', label: 'Paper details', version: '2.0.0-rc.1' }],
  ])('reads %s', (value, parsed) => {
    expect(parsePromptVersion(value)).toEqual(parsed);
  });

  it.each([
    'ifca-e157c7b/p2.5',
    'ifca-e157c7b/r3.5',
    '2026-04',
    'p2',
    '',
    'large@1.0',
    'large@v1.0.0',
    'Large@1.0.0',
    'large@1.0.0 ',
    'huge@1.0.0',
    'constructor@1.0.0',
    'toString@1.0.0',
  ])('leaves %s as an older or unknown form', (value) => {
    expect(parsePromptVersion(value)).toBeNull();
  });

  it('reads nothing as nothing', () => {
    expect(parsePromptVersion(undefined)).toBeNull();
    expect(parsePromptVersion(null)).toBeNull();
  });
});

describe('promptVersionText', () => {
  it('names the mode and the version', () => {
    expect(promptVersionText('large@1.0.0')).toBe('Large model, prompts 1.0.0');
    expect(promptVersionText('short-context@1.1.0')).toBe('Short context, prompts 1.1.0');
  });

  it('shows an older form as it is', () => {
    expect(promptVersionText('ifca-e157c7b/p2.5')).toBe('ifca-e157c7b/p2.5');
  });
});

describe('isVersion', () => {
  it('takes only a version that is safe in an address', () => {
    expect(isVersion('1.0.0')).toBe(true);
    expect(isVersion('1.0.0-rc.2')).toBe(true);
    expect(isVersion('1.0')).toBe(false);
    expect(isVersion('1.0.0/../../main')).toBe(false);
    expect(isVersion('1.0.0?x=1')).toBe(false);
  });
});
