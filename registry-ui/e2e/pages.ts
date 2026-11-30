export type Viewer = 'visitor' | 'author' | 'curator' | 'admin';

/** Every page and every state worth checking, with who looks at it. */
export const PAGES: { name: string; path: string; as?: Viewer }[] = [
  { name: 'home', path: '/' },
  { name: 'browse', path: '/browse' },
  { name: 'browse with filters', path: '/browse?q=protein&minScore=15' },
  { name: 'browse with no results', path: '/browse?q=zzz' },
  { name: 'entry', path: '/review/kq7m2xd0aa' },
  { name: 'older version', path: '/review/kq7m2xd0aa/versions/2' },
  { name: 'hidden version', path: '/review/r0s6jf3pvh/versions/1' },
  { name: 'withdrawn entry', path: '/review/e7a5lv0jrm' },
  { name: 'removed entry', path: '/review/removed000' },
  { name: 'missing entry', path: '/review/nope' },
  { name: 'compare', path: '/review/kq7m2xd0aa/compare' },
  { name: 'journals', path: '/journals' },
  { name: 'journal', path: '/journals/9100001' },
  { name: 'statistics', path: '/statistics' },
  { name: 'about', path: '/about' },
  { name: 'help', path: '/help' },
  { name: 'api', path: '/help/api' },
  { name: 'agent skill', path: '/agent-skill' },
  { name: 'privacy', path: '/privacy' },
  { name: 'sign in', path: '/sign-in' },
  { name: 'submit, signed out', path: '/submit' },
  { name: 'not found', path: '/nothing/here' },
  { name: 'account', path: '/account', as: 'author' },
  { name: 'confirm email', path: '/account/confirm-email?token=x', as: 'author' },
  { name: 'my entries', path: '/my-entries', as: 'author' },
  { name: 'submit', path: '/submit', as: 'author' },
  { name: 'copilot', path: '/submit/q2draft0aa/copilot', as: 'author' },
  { name: 'editor', path: '/submit/q2draft0aa', as: 'author' },
  { name: 'editor with a request', path: '/submit/q3back0bb1', as: 'author' },
  { name: 'queue', path: '/queue', as: 'curator' },
  { name: 'queue refused', path: '/queue', as: 'author' },
  { name: 'reviewing a change', path: '/reviewing/s1y9ka5pqd', as: 'curator' },
  { name: 'reviewing a new entry', path: '/reviewing/q4new0cc2', as: 'admin' },
  { name: 'journal team', path: '/journals/9100001/team', as: 'curator' },
  { name: 'accounts', path: '/admin/accounts', as: 'admin' },
  { name: 'manage journals', path: '/admin/journals', as: 'admin' },
  { name: 'manage journal', path: '/admin/journals/9100001', as: 'admin' },
  { name: 'journal requests', path: '/admin/requests', as: 'admin' },
  { name: 'audit', path: '/admin/audit', as: 'admin' },
  { name: 'audit with a broken chain', path: '/admin/audit?stream=broken', as: 'admin' },
];

export function url(path: string, as: Viewer = 'visitor'): string {
  return `${path}${path.includes('?') ? '&' : '?'}fast&as=${as}`;
}
