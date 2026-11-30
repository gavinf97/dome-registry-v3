/** Codes the API sends to /login?error=. Each becomes a sentence that says what to do next. */
export const LOGIN_PROBLEMS: Record<string, string> = {
  provider_unavailable: 'The login service did not answer. Try again in a few minutes, or use another one.',
  cancelled: 'The login was stopped before it finished. You are not signed in.',
  login_failed: 'The login did not work. Try again. If it fails again, use another service.',
  login_expired: 'The login took too long. Start again.',
  suspended: 'This account is suspended. Write to the DOME team to ask why.',
  sign_in_again:
    'Sign in again, then add the new login from your account page within 15 minutes. This protects your account.',
  identity_in_use:
    'That login already belongs to another Registry account, so it was not added. Sign in with it to open that account.',
  orcid_in_use:
    'That ORCID iD already belongs to another Registry account, so it was not added. Sign in with ORCID to open that account.',
};

export function loginProblem(code: string | undefined): string {
  if (!code) return '';
  return LOGIN_PROBLEMS[code] ?? 'The login did not work. Try again.';
}
