import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { CopilotApi } from '../../core/api/copilot.api';
import { COPILOT_MODES, isVersion } from '../../core/dome/prompt-version';

type ModeId = 'large' | 'small' | 'short-context' | 'details';

interface ModeSection {
  /** Also the id of its heading, which pages link to. */
  id: ModeId;
  icon: string;
  /** What it is for and which models suit it. */
  suits: string;
  steps: string[];
}

export interface PromptLink {
  label: string;
  href: string;
}

const REPOSITORY = 'https://github.com/gavinf97/dome-copilot-local';
const FOLDER = 'src/dome_copilot/core/prompts';

/** The modes with a settings file of their own. Paper details uses the shared settings alone. */
const WITH_SETTINGS = new Set(['large', 'small', 'short-context']);

/** The prompts of one mode at the tag of its version. Tags are made at release. */
export function promptLinks(id: string, version: string): PromptLink[] {
  const tag = `prompts-${id}-${version}`;
  return [
    { label: 'Prompts', href: `${REPOSITORY}/tree/${tag}/${FOLDER}/${id}` },
    { label: 'Shared words', href: `${REPOSITORY}/tree/${tag}/${FOLDER}/shared` },
    ...(WITH_SETTINGS.has(id)
      ? [{ label: 'Settings', href: `${REPOSITORY}/blob/${tag}/${FOLDER}/${id}/settings.json` }]
      : []),
    { label: 'Changes', href: `${REPOSITORY}/blob/${tag}/${FOLDER}/${id}/CHANGELOG.md` },
  ];
}

@Component({
  selector: 'app-about-copilot',
  templateUrl: './copilot.html',
  styleUrl: './copilot.scss',
})
export class AboutCopilot {
  private readonly copilot = inject(CopilotApi);

  protected readonly title = (id: ModeId): string => COPILOT_MODES.get(id) ?? id;

  protected readonly sections: readonly ModeSection[] = [
    {
      id: 'large',
      icon: 'book',
      suits:
        'For large online models such as GPT, Claude, Gemini, DeepSeek, GLM and Mistral Large, and used by the built-in DeepSeek model.',
      steps: [
        'Checks that the paper builds or tests a machine learning model, and turns away reviews, protocols and papers that only mention machine learning.',
        'Reads the whole paper and drafts all 21 answers in one call, or one DOME area at a time if that call fails.',
        'Checks the 21 answers together in a second call, and keeps a change only when its quote is in the paper.',
        'Looks for the quote of each answer in the paper, and marks one it cannot find.',
      ],
    },
    {
      id: 'small',
      icon: 'list',
      suits: 'For a model that can take the whole paper but is less capable, such as one on your own computer.',
      steps: [
        'Checks that the paper describes a machine learning method.',
        'Reads the whole paper and drafts the answers of one DOME area at a time, two areas at once.',
        'Sends the answers of each area when they are ready, with no second check.',
        'Looks for the quote of each answer in the paper, and marks one it cannot find.',
      ],
    },
    {
      id: 'short-context',
      icon: 'search',
      suits: 'For a model with a small input limit, such as the built-in AI4EOSC model, which takes 11,008 tokens at a time.',
      steps: [
        'Cuts the paper into passages and indexes them with an embedding model.',
        "Writes a short card of the paper's own work in one call, which also checks that the paper describes a machine learning method.",
        'Drafts each of the 21 answers in a call of its own, from the card and the closest passages that fit, best first and at most 8.',
        'Asks again after 30, 45 and 60 seconds when the model gives a blank reply, as a busy provider does, and stops after three answers in a row get none, keeping the drafts so far.',
        'Looks for the quote of each answer in the paper, and marks one it cannot find, with no second check.',
      ],
    },
    {
      id: 'details',
      icon: 'tags',
      suits: 'For the optional details of an entry, drafted with the model you choose.',
      steps: [
        'Checks that the paper describes a machine learning method.',
        'Reads the whole paper and drafts the details of one DOME area at a time, in the words of the small model mode.',
        'Leaves out a detail that the paper does not report.',
        'Looks for the quote of each detail in the paper, and marks one it cannot find.',
      ],
    },
  ];

  private readonly modes = rxResource({ stream: () => this.copilot.modes() });

  /** The version of each mode that Copilot runs now. Empty when the call fails. */
  protected readonly versions = computed(() => {
    const listed = this.modes.hasValue() ? this.modes.value().modes : [];
    return new Map(listed.filter((m) => isVersion(m.version)).map((m) => [m.id, m.version]));
  });

  protected readonly links = promptLinks;
}
