import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

interface Integration {
  name: string;
  /** File in assets, with its size at display height. */
  logo: { file: string; width: number; height: number };
  how: string;
  links: ({ label: string } & ({ href: string; route?: undefined } | { route: string; href?: undefined }))[];
}

@Component({
  selector: 'app-about-integrations',
  imports: [RouterLink],
  templateUrl: './integrations.html',
  styleUrl: './integrations.scss',
})
export class AboutIntegrations {
  protected readonly groups: { id: string; icon: string; title: string; text: string; items: Integration[] }[] = [
    {
      id: 'signing-in',
      icon: 'key',
      title: 'Signing in',
      text: 'Sign in with an account you already have.',
      items: [
        {
          name: 'ORCID',
          logo: { file: 'logos/orcid.svg', width: 133, height: 40 },
          how: 'Links entries to the right person.',
          links: [{ label: 'orcid.org', href: 'https://orcid.org/' }],
        },
        {
          name: 'Life Science Login',
          logo: { file: 'logos/ls-login.webp', width: 180, height: 40 },
          how: 'Lets you sign in with an institutional account.',
          links: [{ label: 'Life Science Login', href: 'https://lifescience-ri.eu/ls-login/' }],
        },
      ],
    },
    {
      id: 'papers',
      icon: 'publication',
      title: 'Papers',
      text: 'These services provide the details of each paper.',
      items: [
        {
          name: 'Europe PMC',
          logo: { file: 'logos/europe-pmc.webp', width: 172, height: 40 },
          how: 'Provides paper details and open full text.',
          links: [{ label: 'europepmc.org', href: 'https://europepmc.org/' }],
        },
        {
          name: 'Crossref',
          logo: { file: 'logos/crossref.svg', width: 118, height: 40 },
          how: 'Provides details of papers outside Europe PMC.',
          links: [{ label: 'crossref.org', href: 'https://www.crossref.org/' }],
        },
      ],
    },
    {
      id: 'finding',
      icon: 'search',
      title: 'Finding and keeping entries',
      text: 'These services help people find and reuse entries.',
      items: [
        {
          name: 'Bioschemas',
          logo: { file: 'logos/bioschemas.svg', width: 170, height: 40 },
          how: 'Makes entries readable by search engines.',
          links: [{ label: 'bioschemas.org', href: 'https://bioschemas.org/' }],
        },
        {
          name: 'Identifiers.org',
          logo: { file: 'logos/identifiers.webp', width: 133, height: 40 },
          how: 'Gives each entry a lasting identifier.',
          links: [
            { label: 'identifiers.org', href: 'https://identifiers.org/' },
            { label: 'The dome prefix', href: 'https://registry.identifiers.org/registry/dome' },
          ],
        },
        {
          name: 'FAIRsharing',
          logo: { file: 'logos/fairsharing.svg', width: 122, height: 40 },
          how: 'Lists the Registry and the DOME Recommendations.',
          links: [{ label: 'The Registry on FAIRsharing', href: 'https://fairsharing.org/6198' }],
        },
        {
          name: 'Zenodo',
          logo: { file: 'logos/zenodo.svg', width: 110, height: 40 },
          how: 'Archives copies of the whole Registry.',
          links: [{ label: 'The Registry on Zenodo', href: 'https://doi.org/10.5281/zenodo.18301460' }],
        },
        {
          name: 'EBI Search',
          logo: { file: 'logos/ebi-search.webp', width: 78, height: 40 },
          how: 'Indexes entries alongside other EMBL-EBI resources.',
          links: [{ label: 'EBI Search', href: 'https://www.ebi.ac.uk/ebisearch/' }],
        },
        {
          name: 'DOME Observatory',
          logo: { file: 'brand/observatory-light.svg', width: 270, height: 72 },
          how: 'Links its records to entries for the same paper.',
          links: [{ label: 'observatory.dome-ml.org', href: 'https://observatory.dome-ml.org' }],
        },
      ],
    },
    {
      id: 'writing',
      icon: 'pencil-alt',
      title: 'Writing entries',
      text: 'These tools draft answers for a person to check.',
      items: [
        {
          name: 'DOME Copilot',
          logo: { file: 'brand/copilot-light.svg', width: 270, height: 72 },
          how: 'Drafts answers inside the Registry, and on its own website with a model you choose.',
          links: [{ label: 'DOME Copilot', href: 'https://copilot.elixir-ireland.ie/' }],
        },
        {
          name: 'DOME agent skill',
          logo: { file: 'brand/agent-skill-light.svg', width: 270, height: 72 },
          how: 'Drafts a report in your own coding agent, and is still a prototype.',
          links: [{ label: 'About the agent skill', route: '/agent-skill' }],
        },
      ],
    },
  ];
}
