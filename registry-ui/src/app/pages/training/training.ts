import { Component } from '@angular/core';
import { CopyButton } from '../../shared/copy-button';

const LESSON = 'https://gavinf97.github.io/dome-tutorial-maqc-2026/';

/** From the Training page of dome-ml.org, read on 30 November 2026. */
@Component({
  selector: 'app-training',
  imports: [CopyButton],
  templateUrl: './training.html',
  styleUrl: './training.scss',
})
export class Training {
  protected readonly citation =
    'Farrell, G. (2026). Publishing Reusable AI/ML Models in the Life Sciences (MAQC 2026 Technical Tutorial P06). Zenodo. https://doi.org/10.5281/zenodo.22900624';

  protected readonly icons: Record<string, string> = {
    Talk: 'comments',
    Video: 'youtube',
    Course: 'graduation-cap',
    Webinar: 'users',
  };

  protected readonly courseLinks = [
    { icon: 'globe', label: 'Lesson website', href: LESSON },
    { icon: 'documentation', label: 'Slides on Zenodo', href: 'https://doi.org/10.5281/zenodo.22900624' },
    {
      icon: 'training',
      label: 'Record on ELIXIR TeSS',
      href: 'https://tess.elixir-europe.org/materials/publishing-reusable-ai-ml-models-in-the-life-sciences-maqc-2026-technical-tutorial-p06',
    },
  ];

  protected readonly chapters = [
    { label: 'The DOME Recommendations', href: `${LESSON}chapters/chapter_01_dome/` },
    { label: 'The DOME Registry', href: `${LESSON}chapters/chapter_02_registry/` },
    { label: 'DOME Copilot', href: `${LESSON}chapters/chapter_03_copilot/` },
    { label: 'Open and sustainable AI', href: `${LESSON}chapters/chapter_04_osai/` },
    { label: 'Agent skills', href: `${LESSON}chapters/chapter_05_agentic/` },
  ];

  protected readonly more = [
    {
      title: 'FAIRsharing Annual Webinar 2026',
      kind: 'Talk',
      date: 'January 2026',
      text: 'DOME and OSAI in the AI resources section of the webinar.',
      link: { label: 'Slides on Zenodo', href: 'https://zenodo.org/records/18255924' },
    },
    {
      title: 'DOME Registry in a nutshell',
      kind: 'Video',
      date: 'November 2025',
      text: 'A short explanation of the Registry, from the UNIPD SCIENCE4ALL programme.',
      link: { label: 'Watch on YouTube', href: 'https://www.youtube.com/shorts/XN8o1YGIpxE' },
    },
    {
      title: 'AI and machine learning in life sciences',
      kind: 'Course',
      date: 'May 2025',
      text: 'An ELIXIR course in Aussois on machine learning, generative models and regulation, including DOME.',
      link: { label: 'View the course', href: 'https://moodle.france-bioinformatique.fr/course/view.php?id=34' },
    },
    {
      title: 'DOME training course',
      kind: 'Course',
      date: 'April 2025',
      text: 'Using the Registry and applying the DOME Recommendations in research.',
      link: { label: 'Open the course', href: 'https://biodataanalysisgroup.github.io/DOME-Training-Course/' },
    },
    {
      title: 'DOME Registry tutorial v2',
      kind: 'Video',
      date: 'February 2025',
      text: 'How to create an entry, shown in the first Registry.',
      link: { label: 'Watch on YouTube', href: 'https://www.youtube.com/watch?v=fmVppa9ESw0' },
    },
    {
      title: 'DOME best practices webinar',
      kind: 'Webinar',
      date: 'September 2024',
      text: 'Machine learning best practices and the DOME Recommendations, with ELIXIR.',
      link: {
        label: 'View the webinar',
        href: 'https://elixir-europe.org/events/dome-machine-learning-best-practices-recommendations-webinar',
      },
    },
  ];
}
