import { Component, input } from '@angular/core';

/** The head of the pages where DOME Copilot works: its logo on navy, as on the Ecosystem page. */
@Component({
  selector: 'app-copilot-banner',
  template: `
    <section class="banner" aria-label="DOME Copilot">
      <div class="inner">
        <img src="assets/brand/copilot.svg" alt="DOME Copilot" width="300" height="80" />
        <div class="words">
          <h1>{{ heading() }}</h1>
          @if (paper()) {
            <p class="paper">{{ paper() }}</p>
          }
          <p>
            {{ text() || standard }}
          </p>
        </div>
      </div>
    </section>
  `,
  styles: `
    .banner {
      border-bottom: 3px solid var(--dome-orange);
      background: var(--dome-navy);
      color: var(--dome-surface);
    }

    .inner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-4) var(--space-5);
      max-width: 1200px;
      margin: 0 auto;
      padding: var(--space-5) var(--space-4);

      @media (min-width: 768px) {
        padding-inline: var(--space-5);
      }
    }

    img {
      flex: none;
      width: 270px;
      max-width: 100%;
      height: auto;
    }

    .words {
      flex: 1 1 24rem;
      min-width: 0;
      max-width: 46rem;
    }

    h1 {
      margin-bottom: var(--space-2);
      color: var(--dome-surface);
      font-size: clamp(1.5rem, 4vw, 2rem);
    }

    p {
      margin: 0;
    }

    .paper {
      margin-bottom: var(--space-2);
      color: var(--dome-pale);
      font-weight: 700;
    }
  `,
})
export class CopilotBanner {
  readonly heading = input.required<string>();
  readonly paper = input('');
  /** In place of the usual sentence. */
  readonly text = input('');
  protected readonly standard =
    'DOME Copilot reads the paper and drafts the 21 answers, with a sentence from the paper beside each one. You check them before anything is sent.';
}
