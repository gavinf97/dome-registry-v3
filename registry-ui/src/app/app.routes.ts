import { inject } from '@angular/core';
import { RedirectFunction, Router, Routes } from '@angular/router';
import { signedInGuard, unsavedGuard } from './core/auth/guards';

/** Old addresses keep their query, so saved searches still work. */
const to =
  (path: string): RedirectFunction =>
  ({ queryParams }) =>
    inject(Router).createUrlTree([path], { queryParams });

const signedIn = [signedInGuard];

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./pages/home/home').then((m) => m.Home) },

  { path: 'intro', redirectTo: '/' },
  { path: 'review', pathMatch: 'full', redirectTo: to('/browse') },
  { path: 'search', redirectTo: to('/browse') },
  { path: 'stats', redirectTo: '/statistics' },
  { path: 'DSW', redirectTo: '/submit' },

  { path: 'browse', title: 'Browse', loadComponent: () => import('./pages/browse/browse').then((m) => m.Browse) },
  { path: 'review/:id', loadComponent: () => import('./pages/entry/entry').then((m) => m.Entry) },
  { path: 'review/:id/versions/:n', loadComponent: () => import('./pages/entry/entry').then((m) => m.Entry) },
  {
    path: 'review/:id/compare',
    title: 'Compare versions',
    loadComponent: () => import('./pages/entry/compare').then((m) => m.Compare),
  },
  { path: 'journals', title: 'Journals', loadComponent: () => import('./pages/journals/journals').then((m) => m.Journals) },
  { path: 'journals/:id', loadComponent: () => import('./pages/journals/journal').then((m) => m.JournalPage) },
  {
    path: 'journals/:id/team',
    title: 'Journal team',
    canActivate: signedIn,
    loadComponent: () => import('./pages/journals/team').then((m) => m.Team),
  },
  { path: 'statistics', title: 'Statistics', loadComponent: () => import('./pages/statistics/statistics').then((m) => m.Statistics) },
  { path: 'about', title: 'About', loadComponent: () => import('./pages/about/about').then((m) => m.About) },
  { path: 'help', title: 'Help', loadComponent: () => import('./pages/help/help').then((m) => m.Help) },
  { path: 'help/api', title: 'API', loadComponent: () => import('./pages/help/api').then((m) => m.ApiHelp) },
  {
    path: 'agent-skill',
    title: 'DOME agent skill',
    loadComponent: () => import('./pages/agent-skill/agent-skill').then((m) => m.AgentSkill),
  },
  { path: 'privacy', title: 'Privacy', loadComponent: () => import('./pages/privacy/privacy').then((m) => m.Privacy) },

  // The API sends failed logins here, with a code.
  { path: 'login', title: 'Sign in', loadComponent: () => import('./pages/account/sign-in').then((m) => m.SignIn) },
  { path: 'sign-in', title: 'Sign in', loadComponent: () => import('./pages/account/sign-in').then((m) => m.SignIn) },
  {
    path: 'account/confirm-email',
    title: 'Confirm email',
    loadComponent: () => import('./pages/account/confirm-email').then((m) => m.ConfirmEmail),
  },
  {
    path: 'account',
    title: 'Account',
    canActivate: signedIn,
    loadComponent: () => import('./pages/account/account').then((m) => m.AccountPage),
  },
  {
    path: 'my-entries',
    title: 'My entries',
    canActivate: signedIn,
    loadComponent: () => import('./pages/my-entries/my-entries').then((m) => m.MyEntries),
  },

  { path: 'submit', title: 'Submit', loadComponent: () => import('./pages/submit/submit').then((m) => m.Submit) },
  {
    path: 'submit/:id/copilot',
    title: 'Draft with DOME Copilot',
    canActivate: signedIn,
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./pages/submit/copilot').then((m) => m.CopilotPage),
  },
  {
    path: 'submit/:id',
    title: 'Edit entry',
    canActivate: signedIn,
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./pages/submit/editor').then((m) => m.Editor),
  },

  {
    path: 'queue',
    title: 'Review queue',
    canActivate: signedIn,
    loadComponent: () => import('./pages/queue/queue').then((m) => m.Queue),
  },
  {
    path: 'reviewing/:id',
    title: 'Review entry',
    canActivate: signedIn,
    loadComponent: () => import('./pages/reviewing/reviewing').then((m) => m.ReviewingPage),
  },

  {
    path: 'admin',
    canActivate: signedIn,
    loadComponent: () => import('./pages/admin/admin').then((m) => m.Admin),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'accounts' },
      { path: 'accounts', title: 'Accounts', loadComponent: () => import('./pages/admin/accounts').then((m) => m.Accounts) },
      { path: 'journals', title: 'Manage journals', loadComponent: () => import('./pages/admin/journals').then((m) => m.AdminJournals) },
      { path: 'journals/:id', title: 'Manage journal', loadComponent: () => import('./pages/admin/journal').then((m) => m.AdminJournalPage) },
      { path: 'requests', title: 'Journal requests', loadComponent: () => import('./pages/admin/requests').then((m) => m.Requests) },
      { path: 'audit', title: 'Audit', loadComponent: () => import('./pages/admin/audit').then((m) => m.Audit) },
    ],
  },

  { path: '**', title: 'Page not found', loadComponent: () => import('./pages/not-found/not-found').then((m) => m.NotFound) },
];
