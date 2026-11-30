import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CopyButton } from '../../shared/copy-button';
import { RECOMMENDATIONS_PAPER, REGISTRY_PAPER, Publication } from './publications';

const reference = (p: Publication) => `${p.authors} ${p.title}. ${p.journal} (${p.year}). https://doi.org/${p.doi}`;

@Component({
  selector: 'app-about-policies',
  imports: [RouterLink, CopyButton],
  templateUrl: './policies.html',
  styleUrl: './policies.scss',
})
export class AboutPolicies {
  protected readonly citations = [
    { id: 'registry', title: 'The DOME Registry', text: reference(REGISTRY_PAPER), what: 'the reference for the Registry' },
    {
      id: 'recommendations',
      title: 'The DOME Recommendations',
      text: reference(RECOMMENDATIONS_PAPER),
      what: 'the reference for the Recommendations',
    },
  ];
}
