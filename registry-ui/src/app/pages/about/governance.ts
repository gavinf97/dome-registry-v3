import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { People, Person } from '../../shared/people';

const orcid = (id: string) => [{ label: 'ORCID', href: `https://orcid.org/${id}` }];

@Component({
  selector: 'app-about-governance',
  imports: [RouterLink, People],
  templateUrl: './governance.html',
})
export class AboutGovernance {
  /** As on the Observatory's Governance page. The ORCID links come from Registry v1. */
  protected readonly board: Person[] = [
    {
      name: 'Sirarat Sarntivijai',
      role: 'Advises on industry adoption & interoperability',
      affiliation: 'Boehringer Ingelheim',
      photo: 'sira.webp',
      links: orcid('0000-0002-2548-641X'),
    },
    {
      name: 'Daniel Garijo',
      role: 'Advises on academia, AI & ontologies',
      affiliation: 'Universidad Politécnica de Madrid',
      photo: 'daniel.webp',
      links: orcid('0000-0003-0454-7145'),
    },
    {
      name: 'Chris Hunter',
      role: 'Advises on scholarly publishing & open science',
      affiliation: 'University of Exeter',
      photo: 'christopher-hunter.webp',
      links: orcid('0000-0002-1335-0881'),
    },
  ];
}
