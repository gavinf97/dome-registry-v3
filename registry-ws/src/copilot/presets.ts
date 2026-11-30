/**
 * Models offered for a person's own key. The list is kept in registry-copilot/copilot/models.json,
 * and presets.spec.ts checks that this copy is the same. Checked against vendor pages on the date
 * in that file.
 */
export interface OwnKeyPreset {
  id: 'openai' | 'anthropic' | 'gemini' | 'mistral';
  label: string;
  models: readonly string[];
  keyUrl: string;
}

export const PRESETS_CHECKED_ON = '2026-11-30';

export const OWN_KEY_PRESETS: readonly OwnKeyPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    models: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6-luna'],
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    keyUrl: 'https://platform.claude.com/settings/keys',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    models: ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-argon'],
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    models: ['mistral-large-4-0', 'mistral-medium-3-5'],
    keyUrl: 'https://console.mistral.ai/api-keys',
  },
];

/** The same pattern as registry-copilot. A model id goes into a JSON body and never into a URL. */
export const MODEL_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,98}[A-Za-z0-9])?$/;
