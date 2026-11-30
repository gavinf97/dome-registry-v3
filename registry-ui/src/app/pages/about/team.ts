import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { People, Person } from '../../shared/people';

const orcid = (id: string) => ({ label: 'ORCID', href: `https://orcid.org/${id}` });
const github = (id: string) => ({ label: 'GitHub', href: `https://github.com/${id}` });
const website = (href: string) => ({ label: 'Website', href });

/**
 * People, roles and links as the live sites publish them. The Observatory comes first, then the
 * dome-ml.org About page, then the Team page of Registry v1.
 */
@Component({
  selector: 'app-about-team',
  imports: [RouterLink, People],
  templateUrl: './team.html',
  styleUrl: './team.scss',
})
export class AboutTeam {
  protected readonly leads: Person[] = [
    {
      name: 'Silvio Tosatto',
      role: 'Lab Principal Investigator',
      affiliation: 'University of Padova',
      photo: 'silvio-tosatto.webp',
      links: [orcid('0000-0003-4525-7793'), website('https://biocomputingup.it/')],
    },
    {
      name: 'Fotis Psomopoulos',
      role: 'Lead PI',
      affiliation: 'CERTH | INAB',
      photo: 'fotis-psomopoulos.webp',
      links: [orcid('0000-0002-0222-4273'), website('https://biodataanalysisgroup.github.io/team/')],
    },
    {
      name: 'Álvaro López García',
      role: 'DOME Copilot Co-PI',
      affiliation: 'CSIC',
      photo: 'alvaro-lopez-garcia.webp',
      links: [orcid('0000-0002-0013-4602'), website('https://www.esfri.eu/alvaro-lopez-garcia')],
    },
  ];

  protected readonly developers: Person[] = [
    {
      name: 'Gavin Farrell',
      role: 'Lead Developer',
      affiliation: 'University of Padova',
      photo: 'gavin.webp',
      links: [orcid('0000-0001-5166-8551'), github('gavinf97')],
    },
    {
      name: 'Omar A Attafi',
      role: 'Lead Developer & PhD Researcher',
      affiliation: 'University of Padova',
      photo: 'omar-attafi.webp',
      links: [orcid('0009-0002-2327-9430'), github('Abdelghaniomar')],
    },
    {
      name: 'Ivan Mičetić',
      role: 'Lab Services Manager',
      affiliation: 'University of Padova',
      photo: 'ivan.webp',
      links: [orcid('0000-0003-1691-8425'), github('ivanmicetic')],
    },
    {
      name: 'Ignacio Heredia',
      role: 'DOME Copilot Developer',
      affiliation: 'CSIC',
      links: [orcid('0000-0001-6317-7100'), github('IgnacioHeredia')],
    },
  ];

  protected readonly past: { name: string; role: string; affiliation?: string; period?: string }[] = [
    { name: 'Damiano Clementel', role: 'Lead developer', affiliation: 'University of Padova', period: '2021 to 2023' },
    { name: 'Ramin Khalili', role: 'Former Developer & Lab Intern', affiliation: 'University of Padova' },
    { name: 'Styliani-Christina (Stella) Fragkouli', role: 'Research Associate', affiliation: 'CERTH' },
    { name: 'Konstantinos Kyritsis', role: 'Research Associate', affiliation: 'CERTH' },
    { name: 'Anastasia (Natasa) Anastasiadou', role: 'Research Associate', affiliation: 'CERTH' },
    { name: 'Jen Harrow', role: 'Former DOME Scientific Coordinator' },
    { name: 'Ian Walsh', role: 'DOME Recommendations author' },
  ];
}
