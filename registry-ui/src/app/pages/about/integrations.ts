import { Component } from '@angular/core';

interface Integration {
  name: string;
  /** File in assets/logos, with its size at display height. */
  logo?: { file: string; width: number; height: number };
  what: string;
  how: string;
  links: { label: string; href: string }[];
}

@Component({
  selector: 'app-about-integrations',
  templateUrl: './integrations.html',
  styleUrl: './integrations.scss',
})
export class AboutIntegrations {
  protected readonly groups: { id: string; title: string; text: string; items: Integration[] }[] = [
    {
      id: 'signing-in',
      title: 'Signing in',
      text: 'The sign in page lists the services that are switched on.',
      items: [
        {
          name: 'ORCID',
          logo: { file: 'orcid.svg', width: 133, height: 40 },
          what: 'A lasting identifier for researchers.',
          how: 'People sign in with ORCID, so an entry is linked to the right person. An imported entry can be claimed by the ORCID iD it belongs to.',
          links: [{ label: 'orcid.org', href: 'https://orcid.org/' }],
        },
        {
          name: 'Life Science Login',
          logo: { file: 'ls-login.webp', width: 180, height: 40 },
          what: 'A login service for life science websites, which accepts institutional accounts.',
          how: 'It is a second way to sign in. The Registry asks for a name and a suggested email address.',
          links: [{ label: 'Life Science Login', href: 'https://lifescience-ri.eu/ls-login/' }],
        },
      ],
    },
    {
      id: 'papers',
      title: 'Papers',
      text: 'The Registry asks these services about a paper when you give its identifier.',
      items: [
        {
          name: 'Europe PMC',
          logo: { file: 'europe-pmc.webp', width: 172, height: 40 },
          what: 'An open collection of life science articles and their details.',
          how: 'The Registry reads the title, authors, journal and identifiers of a paper, and its open text for a Copilot run when there is one.',
          links: [{ label: 'europepmc.org', href: 'https://europepmc.org/' }],
        },
        {
          name: 'Crossref',
          what: 'The registration agency for the DOIs of most journal articles.',
          how: 'It gives the details of a paper that Europe PMC does not hold.',
          links: [{ label: 'crossref.org', href: 'https://www.crossref.org/' }],
        },
      ],
    },
    {
      id: 'finding',
      title: 'Finding and keeping entries',
      text: 'These services help people and programs to find the Registry and its entries.',
      items: [
        {
          name: 'Bioschemas',
          logo: { file: 'bioschemas.svg', width: 170, height: 40 },
          what: 'Structured descriptions for life science web pages, built on schema.org.',
          how: 'Each entry is available as JSON-LD, so search engines and programs can read it.',
          links: [{ label: 'bioschemas.org', href: 'https://bioschemas.org/' }],
        },
        {
          name: 'Identifiers.org',
          logo: { file: 'identifiers.webp', width: 133, height: 40 },
          what: 'A resolver for lasting identifiers in the life sciences.',
          how: 'The short ids of entries are registered there under the prefix dome. They did not change in this version.',
          links: [
            { label: 'identifiers.org', href: 'https://identifiers.org/' },
            { label: 'The dome prefix', href: 'https://registry.identifiers.org/registry/dome' },
          ],
        },
        {
          name: 'FAIRsharing',
          logo: { file: 'fairsharing.svg', width: 122, height: 40 },
          what: 'A catalogue of standards, databases and data policies.',
          how: 'It lists the Registry as a database and the DOME Recommendations as a community standard.',
          links: [{ label: 'The Registry on FAIRsharing', href: 'https://fairsharing.org/6198' }],
        },
        {
          name: 'Zenodo',
          logo: { file: 'zenodo.svg', width: 110, height: 40 },
          what: 'An open repository run by CERN, which gives each record a DOI.',
          how: 'Copies of the whole Registry are archived there from time to time.',
          links: [{ label: 'The Registry on Zenodo', href: 'https://doi.org/10.5281/zenodo.18301460' }],
        },
        {
          name: 'EBI Search',
          logo: { file: 'ebi-search.webp', width: 78, height: 40 },
          what: 'The search engine of EMBL-EBI.',
          how: 'It indexes Registry entries and links them to other EMBL-EBI resources through shared identifiers.',
          links: [{ label: 'EBI Search', href: 'https://www.ebi.ac.uk/ebisearch/' }],
        },
        {
          name: 'DOME Observatory',
          what: 'A public view of the machine learning literature in the life sciences.',
          how: 'Its records link to the Registry entry of the same paper.',
          links: [{ label: 'observatory.dome-ml.org', href: 'https://observatory.dome-ml.org' }],
        },
      ],
    },
    {
      id: 'writing',
      title: 'Writing entries',
      text: 'Two tools help people to draft an entry. A person checks every answer before it is sent.',
      items: [
        {
          name: 'DOME Copilot',
          what: 'It reads a paper and drafts answers to the questions with a language model.',
          how: 'It runs inside the Registry. Its questions come from the DOME Copilot of IFCA, CSIC.',
          links: [{ label: 'DOME Copilot', href: 'https://dome-copilot.ifca.es/' }],
        },
        {
          name: 'DOME agent skill',
          what: 'Instructions for a coding agent, to draft a report on your own computer.',
          how: 'It is a prototype. Once it is updated for this version, it will save drafts and nothing else.',
          links: [{ label: 'About the agent skill', href: '/agent-skill' }],
        },
      ],
    },
    {
      id: 'planned',
      title: 'In Registry v1, and not yet in this version',
      text: 'These were connected to the first Registry. They are not connected to this version yet.',
      items: [
        {
          name: 'APICURON',
          what: 'A service that records and credits curation work.',
          how: 'It receives curation activity by ORCID iD, and the work then appears on the curator\'s profile.',
          links: [{ label: 'apicuron.org', href: 'https://apicuron.org/' }],
        },
        {
          name: 'DOME Wizard',
          what: 'A guided questionnaire built on the Data Stewardship Wizard.',
          how: 'It was the main way to write an entry in Registry v1.',
          links: [
            { label: 'DOME Wizard', href: 'https://dome.dsw.elixir-europe.org/' },
            { label: 'Data Stewardship Wizard', href: 'https://ds-wizard.org/' },
          ],
        },
      ],
    },
  ];
}
