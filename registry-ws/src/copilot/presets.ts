/**
 * The model services a person's own API key can be used with. The person writes the name of the
 * model, because a list of models would always be out of date. registry-copilot holds the address
 * of each service, and presets.spec.ts checks that both name the same ones.
 */
export interface OwnKeyPreset {
  id: 'openai' | 'anthropic' | 'gemini' | 'mistral';
  label: string;
  keyUrl: string;
  /** Where the provider lists the names of its models. */
  modelsUrl: string;
}

export const OWN_KEY_PRESETS: readonly OwnKeyPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    modelsUrl: 'https://developers.openai.com/api/docs/models',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    keyUrl: 'https://platform.claude.com/settings/keys',
    modelsUrl: 'https://platform.claude.com/docs/en/about-claude/models/overview',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    modelsUrl: 'https://aistudio.google.com/docs/models',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    modelsUrl: 'https://docs.mistral.ai/models',
  },
];

/** The same pattern as registry-copilot. A model id goes into a JSON body and never into a URL. */
export const MODEL_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,98}[A-Za-z0-9])?$/;
