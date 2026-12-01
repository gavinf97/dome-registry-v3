import { LOGIN_PROBLEMS, loginProblem } from './login-problems';

describe('loginProblem', () => {
  it('has a sentence for each code the API sends', () => {
    for (const code of [
      'provider_unavailable', 'cancelled', 'login_failed', 'login_expired', 'suspended', 'sign_in_again',
      'identity_in_use', 'orcid_in_use',
    ]) {
      expect(LOGIN_PROBLEMS[code]).toMatch(/\.$/);
    }
  });

  it('does not show text that came from the address', () => {
    expect(loginProblem('<b>anything</b>')).toBe('The login did not work, please try again.');
    expect(loginProblem(undefined)).toBe('');
  });
});
