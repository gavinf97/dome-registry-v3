import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CopyButton } from '../../shared/copy-button';
import { Tab, Tabs } from '../../shared/tabs';

interface Agent extends Tab {
  /** Commands that have been checked. */
  commands: { label: string; text: string }[];
  steps: string[];
  beingPrepared?: string;
}

const CLONE = 'git clone https://github.com/gavinf97/dome-agent-skill.git';
const FOLLOW =
  'Follow the instructions in dome-agent-skill/SKILL.md for this paper: https://doi.org/YOUR-DOI';

@Component({
  selector: 'app-agent-skill',
  imports: [CopyButton, RouterLink, Tabs],
  templateUrl: './agent-skill.html',
  styleUrl: './agent-skill.scss',
})
export class AgentSkill {
  protected readonly active = signal('claude-code');
  protected readonly agents: Agent[] = [
    {
      id: 'claude-code',
      label: 'Claude Code',
      steps: [
        'Run the two commands below inside a Claude Code session.',
        'Ask Claude Code to assess your paper, and give its DOI.',
        'Read the report and the answers it writes to your folder.',
      ],
      commands: [
        { label: 'Add the marketplace', text: '/plugin marketplace add gavinf97/dome-agent-skill' },
        { label: 'Install the skill', text: '/plugin install dome-agent-skill@dome-marketplace' },
      ],
    },
    {
      id: 'claude-ai',
      label: 'claude.ai',
      beingPrepared: 'Steps for uploading the skill to claude.ai are being prepared. They have not been checked yet.',
      steps: [
        'For now, use Claude Code, or another agent on your own computer with the steps under Other agents.',
      ],
      commands: [],
    },
    {
      id: 'codex',
      label: 'Codex',
      beingPrepared: 'An install step for Codex is being prepared. The route below works with any agent that can read files and run Python.',
      steps: ['Clone the repository.', 'Start the agent in the folder that holds the clone.', 'Ask it to follow SKILL.md.'],
      commands: [
        { label: 'Clone the repository', text: CLONE },
        { label: 'What to ask the agent', text: FOLLOW },
      ],
    },
    {
      id: 'gemini',
      label: 'Gemini CLI',
      beingPrepared: 'An install step for Gemini CLI is being prepared. The route below works with any agent that can read files and run Python.',
      steps: ['Clone the repository.', 'Start the agent in the folder that holds the clone.', 'Ask it to follow SKILL.md.'],
      commands: [
        { label: 'Clone the repository', text: CLONE },
        { label: 'What to ask the agent', text: FOLLOW },
      ],
    },
    {
      id: 'other',
      label: 'Other agents',
      steps: [
        'Clone the repository.',
        'Start your agent in the folder that holds the clone. It must be able to read files, run Python and reach the web.',
        'Ask it to follow SKILL.md for your paper.',
      ],
      commands: [
        { label: 'Clone the repository', text: CLONE },
        { label: 'What to ask the agent', text: FOLLOW },
      ],
    },
  ];
}
