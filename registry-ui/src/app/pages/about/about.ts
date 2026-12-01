import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DOME_SECTIONS } from '../../core/dome/fields';
import { FlowStep, FlowStrip } from '../../shared/flow-strip';
import { InfoTip } from '../../shared/info-tip';
import { PUBLICATIONS } from './publications';

@Component({
  selector: 'app-about',
  imports: [FlowStrip, InfoTip, RouterLink],
  templateUrl: './about.html',
  styles: `
    .band .dome-tiles {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
    }

    @media (min-width: 1200px) {
      .band .dome-tiles {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
    }

    .dome-tiles h3 {
      margin: 0 0 var(--space-2);
    }
  `,
})
export class About {
  protected readonly publications = PUBLICATIONS;
  protected readonly parts = DOME_SECTIONS;
  protected readonly steps: FlowStep[] = [
    { title: 'Paper', mark: 'paper', text: 'Add a paper by its PDF or DOI.' },
    { title: 'Draft', mark: 'copilot', text: 'Answer 21 questions, with or without DOME Copilot.' },
    { title: 'Review', mark: 'review', text: 'A curator checks the entry.' },
    { title: 'Publish', mark: 'publish', text: 'The entry goes online with its own address.' },
  ];
}
