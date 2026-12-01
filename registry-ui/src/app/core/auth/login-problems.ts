/** Codes the API sends to /login?error=. Each becomes a sentence that says what to do next. */
export const LOGIN_PROBLEMS: Record<string, string> = {
  provider_unavailable: 'The login service did not answer, please try again in a few minutes or use another one.',
  cancelled: 'The login was stopped, so you are not signed in.',
  login_failed: 'The login did not work, please try again or use another service.',
  login_expired: 'The login took too long, please start again.',
  suspended: 'This account is suspended - write to the DOME team to ask why.',
  sign_in_again:
    'To protect your account, sign in again and add the new login within 15 minutes.',
  identity_in_use:
    'That login belongs to another Registry account - sign in with it to open that account.',
  orcid_in_use:
    'That ORCID iD belongs to another Registry account - sign in with ORCID to open that account.',
};

export function loginProblem(code: string | undefined): string {
  if (!code) return '';
  return LOGIN_PROBLEMS[code] ?? 'The login did not work, please try again.';
}
