/**
 * Companies whose address can be filled in with one press. The person writes the name of the
 * model, because a list of models would always be out of date. registry-copilot holds a profile
 * for each host, and presets.spec.ts checks that both name the same ones.
 */
export interface OwnKeyPreset {
  id: 'openai' | 'anthropic' | 'gemini' | 'mistral';
  label: string;
  baseUrl: string;
  keyUrl: string;
  /** Where the provider lists the names of its models. */
  modelsUrl: string;
}

export const OWN_KEY_PRESETS: readonly OwnKeyPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    modelsUrl: 'https://developers.openai.com/api/docs/models',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyUrl: 'https://platform.claude.com/settings/keys',
    modelsUrl: 'https://platform.claude.com/docs/en/about-claude/models/overview',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    modelsUrl: 'https://aistudio.google.com/docs/models',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys',
    modelsUrl: 'https://docs.mistral.ai/models',
  },
];

/**
 * Hosts that registry-copilot calls itself, through the proxy that allows named hosts. Every other
 * host goes through model-relay. The value is the provider written in the record of a run.
 */
export const KNOWN_HOSTS: ReadonlyMap<string, string> = new Map([
  ['api.openai.com', 'openai'],
  ['api.anthropic.com', 'anthropic'],
  ['generativelanguage.googleapis.com', 'gemini'],
  ['api.mistral.ai', 'mistral'],
  ['api.deepseek.com', 'deepseek'],
  ['vllm.cloud.ai4eosc.eu', 'ai4eosc'],
]);

/** The same pattern as registry-copilot. A model name goes into a JSON body and never into a URL. */
export const MODEL_ID =
  /^(?!.*(?:\/\/|\.\.))[A-Za-z0-9@](?:[A-Za-z0-9._:/@+-]{0,198}[A-Za-z0-9])?$/;
