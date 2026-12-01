export interface NewsItem {
  kind: 'News' | 'Event';
  date: string;
  title: string;
  text: string;
  link?: { label: string; href: string; icon?: 'youtube' };
  tags: string[];
}

/**
 * Items about the Registry from the News pages of dome-ml.org and the Observatory, newest first.
 * Dates and links are theirs. Read on 30 November 2026.
 */
export const NEWS: NewsItem[] = [
  {
    kind: 'News',
    date: '2026-09-23',
    title: 'DOME and OSAI tutorial published',
    text: 'The materials of the MAQC 2026 tutorial "Publishing Reusable AI/ML Models in the Life Sciences" are on Zenodo under CC BY-SA 4.0. They cover the DOME Recommendations, the Registry, DOME Copilot, OSAI and agent skills.',
    link: { label: 'View on Zenodo', href: 'https://doi.org/10.5281/zenodo.22900624' },
    tags: ['Tutorial', 'Training', 'DOME', 'Zenodo'],
  },
  {
    kind: 'News',
    date: '2026-01-28',
    title: 'DOME Registry Zenodo archival integration',
    text: 'The full dataset is versioned, and releases are backed up on Zenodo automatically at intervals.',
    link: { label: 'View on Zenodo', href: 'https://zenodo.org/records/18301904' },
    tags: ['Integration', 'Archival', 'Zenodo'],
  },
  {
    kind: 'News',
    date: '2025-12-20',
    title: 'RSQkit DOME Registry software story',
    text: 'The story describes how the Registry software is developed and sustained, as an example for other research infrastructures.',
    link: { label: 'Read the story', href: 'https://everse.software/RSQKit/dome_registry_research_software_story' },
    tags: ['Software', 'Best Practices', 'RSQkit'],
  },
  {
    kind: 'News',
    date: '2025-12-15',
    title: 'DOME Registry 2026 roadmap focus',
    text: 'A roadmap of the technical development planned for the Registry, informed by the meeting of the Scientific Advisory Board.',
    link: { label: 'View the roadmap', href: 'https://zenodo.org/records/17938284' },
    tags: ['Roadmap', 'Development', 'SAB'],
  },
  {
    kind: 'Event',
    date: '2025-11-21',
    title: 'DOME Registry ELIXIR STEERS presentation',
    text: 'Omar Attafi, DOME Registry lead developer, presented the Registry infrastructure to ELIXIR Communities at the ELIXIR STEERS project meeting.',
    link: { label: 'About ELIXIR STEERS', href: 'https://elixir-europe.org/about-us/how-funded/eu-projects/steers' },
    tags: ['Presentation', 'ELIXIR', 'Infrastructure'],
  },
  {
    kind: 'Event',
    date: '2025-11-19',
    title: 'DOME Registry and OSAI presented at Boehringer Ingelheim',
    text: 'Prof. Silvio Tosatto presented the Registry and OSAI in an online webinar for Boehringer Ingelheim.',
    link: { label: 'Visit Boehringer Ingelheim', href: 'https://www.boehringer-ingelheim.com/' },
    tags: ['Presentation', 'Industry', 'Webinar'],
  },
  {
    kind: 'News',
    date: '2025-11-14',
    title: 'DOME Registry in a nutshell video',
    text: 'Gavin Farrell explains the use of the Registry in a short video for the SCIENCE4ALL programme of UNIPD, Italy.',
    link: { label: 'Watch the video', href: 'https://www.youtube.com/shorts/XN8o1YGIpxE?feature=share', icon: 'youtube' },
    tags: ['Video', 'Outreach', 'Science4All'],
  },
  {
    kind: 'News',
    date: '2025-10-27',
    title: 'First DOME Registry SAB meeting',
    text: 'The Scientific Advisory Board of the Registry met for the first time. It discussed the status of the Registry and worked on its technical roadmap.',
    tags: ['SAB', 'Registry', 'Roadmap'],
  },
  {
    kind: 'Event',
    date: '2025-07-04',
    title: 'DOME Registry presented at ISMB/ECCB 2025',
    text: 'The Registry was presented at ISMB/ECCB 2025 with a talk and a poster, "DOME Registry Supporting ML transparency and reproducibility in the life sciences".',
    link: { label: 'View the presentation', href: 'https://zenodo.org/records/15807200' },
    tags: ['Conference', 'ISMB', 'ECCB', 'Poster'],
  },
  {
    kind: 'News',
    date: '2025-04-01',
    title: 'Training available: DOME Registry and Recommendations',
    text: 'A training course on using the Registry and applying the DOME Recommendations in research.',
    link: { label: 'Open the course', href: 'https://biodataanalysisgroup.github.io/DOME-Training-Course/' },
    tags: ['Training', 'Resources', 'Education'],
  },
  {
    kind: 'News',
    date: '2025-02-24',
    title: 'DOME Registry tutorial v2 published',
    text: 'An updated video tutorial on creating entries for the methods in papers.',
    link: { label: 'Watch on YouTube', href: 'https://www.youtube.com/watch?v=fmVppa9ESw0', icon: 'youtube' },
    tags: ['Tutorial', 'Registry', 'Video'],
  },
  {
    kind: 'News',
    date: '2024-12-11',
    title: 'DOME Registry paper published in GigaScience',
    text: 'The paper that describes the Registry was published in GigaScience.',
    link: { label: 'Read the paper', href: 'https://academic.oup.com/gigascience/article/doi/10.1093/gigascience/giae094/7921169' },
    tags: ['Publication', 'Registry'],
  },
  {
    kind: 'News',
    date: '2024-04-10',
    title: 'DOME Registry adopted by GigaScience',
    text: 'GigaScience adopted the Registry for its publication process.',
    link: { label: 'Read the paper', href: 'https://academic.oup.com/gigascience/article/doi/10.1093/gigascience/giae094/7921169' },
    tags: ['Partnership', 'Publishing'],
  },
  {
    kind: 'News',
    date: '2022-09-01',
    title: 'DOME Registry service launched',
    text: 'The Registry went live, to help people put the DOME Recommendations into practice.',
    link: { label: 'Visit the Registry', href: 'https://registry.dome-ml.org/intro' },
    tags: ['Launch', 'Registry'],
  },
];
