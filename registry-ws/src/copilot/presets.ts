/**
 * Companies whose address can be filled in with one press. The person writes the name of the
 * model, because a list of models would always be out of date. Any other address works too. The
 * hosts with a profile in registry-copilot are in KNOWN_HOSTS, and model-relay calls the rest.
 */
export interface OwnKeyPreset {
  id: string;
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
  {
    id: 'xai',
    label: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    keyUrl: 'https://console.x.ai',
    modelsUrl: 'https://docs.x.ai/docs/models',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    modelsUrl: 'https://api-docs.deepseek.com/quick_start/pricing',
  },
  {
    id: 'zai',
    label: 'Z.ai GLM',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    modelsUrl: 'https://docs.z.ai/guides/overview/pricing',
  },
  {
    id: 'qwen',
    label: 'Alibaba Qwen',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    keyUrl: 'https://modelstudio.console.alibabacloud.com',
    modelsUrl: 'https://www.alibabacloud.com/help/en/model-studio/models',
  },
  {
    id: 'kimi',
    label: 'Moonshot Kimi',
    baseUrl: 'https://api.moonshot.ai/v1',
    keyUrl: 'https://platform.moonshot.ai/console/api-keys',
    modelsUrl: 'https://platform.moonshot.ai/docs/pricing/chat',
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    baseUrl: 'https://api.minimax.io/v1',
    keyUrl: 'https://platform.minimax.io/user-center/basic-information/interface-key',
    modelsUrl: 'https://platform.minimax.io/docs/guides/models-intro',
  },
  {
    id: 'cohere',
    label: 'Cohere',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    keyUrl: 'https://dashboard.cohere.com/api-keys',
    modelsUrl: 'https://docs.cohere.com/docs/models',
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    baseUrl: 'https://api.perplexity.ai',
    keyUrl: 'https://www.perplexity.ai/settings/api',
    modelsUrl: 'https://docs.perplexity.ai/getting-started/models',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/settings/keys',
    modelsUrl: 'https://openrouter.ai/models',
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    modelsUrl: 'https://console.groq.com/docs/models',
  },
  {
    id: 'together',
    label: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    keyUrl: 'https://api.together.ai/settings/api-keys',
    modelsUrl: 'https://docs.together.ai/docs/serverless-models',
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    keyUrl: 'https://app.fireworks.ai/settings/users/api-keys',
    modelsUrl: 'https://fireworks.ai/models',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    keyUrl: 'https://cloud.cerebras.ai',
    modelsUrl: 'https://inference-docs.cerebras.ai/models/overview',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    keyUrl: 'https://build.nvidia.com/settings/api-keys',
    modelsUrl: 'https://build.nvidia.com/models',
  },
  {
    id: 'huggingface',
    label: 'Hugging Face',
    baseUrl: 'https://router.huggingface.co/v1',
    keyUrl: 'https://huggingface.co/settings/tokens',
    modelsUrl: 'https://huggingface.co/models',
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

const hostOf = (preset: OwnKeyPreset): string => new URL(preset.baseUrl).host;

/** The companies that can be called now. Without the relay, only those with a profile. */
export const presetsFor = (customHosts: boolean): readonly OwnKeyPreset[] =>
  customHosts ? OWN_KEY_PRESETS : OWN_KEY_PRESETS.filter((p) => KNOWN_HOSTS.has(hostOf(p)));

/** The name in the record of a run. Undefined for an address that is not on the list. */
export const providerOf = (host: string): string | undefined =>
  KNOWN_HOSTS.get(host) ?? OWN_KEY_PRESETS.find((p) => hostOf(p) === host)?.id;

/** The same pattern as registry-copilot. A model name goes into a JSON body and never into a URL. */
export const MODEL_ID =
  /^(?!.*(?:\/\/|\.\.))[A-Za-z0-9@](?:[A-Za-z0-9._:/@+-]{0,198}[A-Za-z0-9])?$/;
