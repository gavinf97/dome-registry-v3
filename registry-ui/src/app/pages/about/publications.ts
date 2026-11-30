export interface Publication {
  title: string;
  authors: string;
  journal: string;
  year: number;
  doi: string;
}

/** Titles and author lists as the Observatory's About page gives them. */
export const RECOMMENDATIONS_PAPER: Publication = {
  title: 'DOME: recommendations for machine learning validation in biology',
  authors:
    'Walsh I, Fishman D, Garcia-Gasulla D, Titma T, Pollastri G, The ELIXIR Machine Learning focus group, Harrow J, Psomopoulos FE, Tosatto SCE.',
  journal: 'Nature Methods',
  year: 2021,
  doi: '10.1038/s41592-021-01205-4',
};

export const REGISTRY_PAPER: Publication = {
  title: 'DOME Registry: implementing community-wide recommendations for reporting machine learning in biology',
  authors:
    'Attafi OA, Clementel D, Kyritsis K, Capriotti E, Farrell G, Fragkouli SC, Castro LJ, Hatos A, Lenaerts T, Mazurenko S, Mozaffari S, Pradelli F, Ruch P, Savojardo C, Turina P, Zambelli F, Piovesan D, Monzon AM, Psomopoulos F, Tosatto SCE.',
  journal: 'GigaScience',
  year: 2024,
  doi: '10.1093/gigascience/giae094',
};

export const PUBLICATIONS: Publication[] = [
  RECOMMENDATIONS_PAPER,
  REGISTRY_PAPER,
  {
    title: 'Open and sustainable AI: challenges, opportunities and the road ahead in the life sciences',
    authors:
      'Farrell G, Adamidi E, Andrade Buono R, Anton M, Attafi OA, Capella-Gutierrez S, Capriotti E, Castro LJ, Cirillo D, Crossman L, Dessimoz C, Dimopoulos A, Fernandez-Diaz R, Fragkouli SC, Goble C, Gu W, Hancock JM, Khanteymoori A, Lenaerts T, Liberante FG, Maccallum P, Monzon AM, Palmblad M, Poveda L, Radulescu O, Shields DC, Sufi S, Vergoulis T, Psomopoulos F, Tosatto SCE.',
    journal: 'Nature Methods',
    year: 2026,
    doi: '10.1038/s41592-026-03037-6',
  },
];
