import { DOCUMENT, inject } from '@angular/core';
import { CanActivateFn, RedirectFunction, Router, Routes } from '@angular/router';
import { signedInGuard, unsavedGuard } from './core/auth/guards';
import { ABOUT_SECTION, DOWNLOAD_SECTION, HELP_SECTION } from './pages/section/sections';

/** Old addresses keep their query and fragment, so saved searches and links into a page still work. */
const to =
  (path: string, section?: string): RedirectFunction =>
  ({ queryParams, fragment }) =>
    inject(Router).createUrlTree([path], { queryParams, fragment: fragment ?? section });

const leave =
  (address: string): CanActivateFn =>
  () => {
    inject(DOCUMENT).location.replace(address);
    return false;
  };

const sectionLayout = () => import('./pages/section/section-layout').then((m) => m.SectionLayout);

const signedIn = [signedInGuard];
/** Pages whose code is loaded ahead. */
const ahead = { preload: true };

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./pages/home/home').then((m) => m.Home) },

  { path: 'intro', redirectTo: '/' },
  { path: 'review', pathMatch: 'full', redirectTo: to('/browse') },
  { path: 'search', redirectTo: to('/browse') },
  { path: 'stats', redirectTo: '/trends' },
  { path: 'statistics', redirectTo: to('/trends') },
  { path: 'DSW', redirectTo: '/submit' },
  { path: 'teams', redirectTo: to('/about/team') },
  { path: 'team', redirectTo: to('/about/team') },
  { path: 'governance', redirectTo: to('/about/governance') },
  { path: 'integrations', redirectTo: to('/about/integrations') },
  { path: 'policies', redirectTo: to('/about/policies') },
  { path: 'licensing', redirectTo: to('/about/policies') },
  { path: 'privacy', redirectTo: to('/about/privacy') },
  { path: 'support', redirectTo: to('/about/support') },
  { path: 'faq', redirectTo: to('/about/support', 'faq') },
  { path: 'api', redirectTo: to('/download/api') },
  { path: 'help/api', redirectTo: to('/download/api') },
  // Training is kept in one place, on dome-ml.org.
  { path: 'training', canActivate: [leave('https://dome-ml.org/training')], children: [] },

  { path: 'browse', title: 'Browse', data: ahead, loadComponent: () => import('./pages/browse/browse').then((m) => m.Browse) },
  { path: 'review/:id', data: ahead, loadComponent: () => import('./pages/entry/entry').then((m) => m.Entry) },
  { path: 'review/:id/versions/:n', loadComponent: () => import('./pages/entry/entry').then((m) => m.Entry) },
  {
    path: 'review/:id/compare',
    title: 'Compare versions',
    loadComponent: () => import('./pages/entry/compare').then((m) => m.Compare),
  },
  { path: 'journals', title: 'Journals', data: ahead, loadComponent: () => import('./pages/journals/journals').then((m) => m.Journals) },
  { path: 'journals/:id', loadComponent: () => import('./pages/journals/journal').then((m) => m.JournalPage) },
  {
    path: 'journals/:id/team',
    title: 'Journal team',
    canActivate: signedIn,
    loadComponent: () => import('./pages/journals/team').then((m) => m.Team),
  },
  { path: 'trends', title: 'Reporting trends', data: ahead, loadComponent: () => import('./pages/trends/trends').then((m) => m.Trends) },
  { path: 'news', title: 'News & Events', loadComponent: () => import('./pages/news/news').then((m) => m.News) },

  // Pages with the links of their group beside them. Some keep short addresses of their own.
  {
    path: 'about',
    data: ABOUT_SECTION,
    loadComponent: sectionLayout,
    children: [
      { path: '', pathMatch: 'full', title: 'About', loadComponent: () => import('./pages/about/about').then((m) => m.About) },
      { path: 'team', title: 'Team', loadComponent: () => import('./pages/about/team').then((m) => m.AboutTeam) },
      { path: 'governance', title: 'Governance', loadComponent: () => import('./pages/about/governance').then((m) => m.AboutGovernance) },
      { path: 'integrations', title: 'Integrations', loadComponent: () => import('./pages/about/integrations').then((m) => m.AboutIntegrations) },
      { path: 'copilot', title: 'DOME Copilot', loadComponent: () => import('./pages/about/copilot').then((m) => m.AboutCopilot) },
      { path: 'policies', title: 'Policies and licence', loadComponent: () => import('./pages/about/policies').then((m) => m.AboutPolicies) },
      { path: 'privacy', title: 'Privacy', loadComponent: () => import('./pages/about/privacy').then((m) => m.AboutPrivacy) },
      { path: 'support', title: 'Support', loadComponent: () => import('./pages/about/support').then((m) => m.AboutSupport) },
    ],
  },
  {
    path: 'download',
    data: DOWNLOAD_SECTION,
    loadComponent: sectionLayout,
    children: [
      { path: '', pathMatch: 'full', title: 'Download', loadComponent: () => import('./pages/download/download').then((m) => m.Download) },
      { path: 'api', title: 'API', loadComponent: () => import('./pages/download/api').then((m) => m.ApiHelp) },
    ],
  },
  {
    path: 'agent-skill',
    data: ABOUT_SECTION,
    loadComponent: sectionLayout,
    children: [
      { path: '', pathMatch: 'full', title: 'DOME agent skill', loadComponent: () => import('./pages/agent-skill/agent-skill').then((m) => m.AgentSkill) },
    ],
  },
  {
    path: '',
    data: HELP_SECTION,
    loadComponent: sectionLayout,
    children: [
      { path: 'help', title: 'Using the Registry', loadComponent: () => import('./pages/help/help').then((m) => m.Help) },
      { path: 'guidelines', title: 'Guidelines', loadComponent: () => import('./pages/guidelines/guidelines').then((m) => m.Guidelines) },
    ],
  },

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

  {
    path: 'submit',
    title: 'Submit',
    canActivate: signedIn,
    loadComponent: () => import('./pages/submit/submit').then((m) => m.Submit),
  },
  {
    path: 'submit/:id/copilot',
    title: 'Draft with DOME Copilot',
    canActivate: signedIn,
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
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
      { path: 'overview', title: 'Administration', loadComponent: () => import('./pages/admin/overview').then((m) => m.Overview) },
      { path: 'entries', title: 'All entries', loadComponent: () => import('./pages/admin/entries').then((m) => m.AdminEntries) },
      { path: 'accounts', title: 'Accounts', loadComponent: () => import('./pages/admin/accounts').then((m) => m.Accounts) },
      { path: 'accounts/:id', title: 'Manage account', loadComponent: () => import('./pages/admin/account').then((m) => m.AdminAccountPage) },
      { path: 'journals', title: 'Manage journals', loadComponent: () => import('./pages/admin/journals').then((m) => m.AdminJournals) },
      { path: 'journals/:id', title: 'Manage journal', loadComponent: () => import('./pages/admin/journal').then((m) => m.AdminJournalPage) },
      { path: 'requests', title: 'Journal requests', loadComponent: () => import('./pages/admin/requests').then((m) => m.Requests) },
      { path: 'claims', title: 'Claim requests', loadComponent: () => import('./pages/admin/claims').then((m) => m.ClaimRequests) },
      { path: 'audit', title: 'Audit', loadComponent: () => import('./pages/admin/audit').then((m) => m.Audit) },
    ],
  },

  { path: '**', title: 'Page not found', loadComponent: () => import('./pages/not-found/not-found').then((m) => m.NotFound) },
];
