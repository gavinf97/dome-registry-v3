import { SideNavItem } from '../../shared/side-nav';

interface SectionData {
  label: string;
  links: SideNavItem[];
}

export const ABOUT_SECTION: SectionData = {
  label: 'About pages',
  links: [
    { label: 'Overview', icon: 'bullseye', route: '/about' },
    { label: 'Team', icon: 'user', route: '/about/team' },
    { label: 'Governance', icon: 'classification', route: '/about/governance' },
    { label: 'Integrations', icon: 'sitemap', route: '/about/integrations' },
    { label: 'DOME Copilot', icon: 'pencil-alt', route: '/about/copilot' },
    { label: 'Policies and licence', icon: 'copy', route: '/about/policies' },
    { label: 'Privacy', icon: 'lock', route: '/about/privacy' },
    { label: 'Support', icon: 'support', route: '/about/support' },
  ],
};

export const HELP_SECTION: SectionData = {
  label: 'Help pages',
  links: [
    { label: 'Using the Registry', icon: 'list', route: '/help' },
    { label: 'Guidelines', icon: 'book', route: '/guidelines' },
  ],
};

export const DOWNLOAD_SECTION: SectionData = {
  label: 'Download pages',
  links: [
    { label: 'Overview', icon: 'download', route: '/download' },
    { label: 'API', icon: 'cogs', route: '/download/api' },
  ],
};
