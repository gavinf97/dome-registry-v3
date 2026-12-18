/**
 * Companies to pick from a list, the same as in DOME Copilot Local (providers.yml there). `models`
 * are only names to start from, seen on 17 December 2026, and any other name can be typed. Any other
 * address works too. The hosts with a profile in registry-copilot are in KNOWN_HOSTS, and
 * model-relay calls the rest.
 */
export interface OwnKeyPreset {
  id: string;
  label: string;
  baseUrl: string;
  keyUrl: string;
  /** Where the provider lists the names of its models. */
  modelsUrl: string;
  /** Shown before "More providers" is opened. */
  main?: boolean;
  /** Names of models to pick from. */
  models?: readonly string[];
}

export const OWN_KEY_PRESETS: readonly OwnKeyPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    modelsUrl: 'https://developers.openai.com/api/docs/models',
    main: true,
    models: ['gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.3-astra'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyUrl: 'https://platform.claude.com/settings/keys',
    modelsUrl: 'https://platform.claude.com/docs/en/about-claude/models/overview',
    main: true,
    models: ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5', 'claude-fable-5-2'],
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    modelsUrl: 'https://aistudio.google.com/docs/models',
    main: true,
    models: ['gemini-4-neon', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-4-carbon'],
  },
  {
    id: 'mistral',
    label: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys',
    modelsUrl: 'https://docs.mistral.ai/models',
    main: true,
    models: ['mistral-large-4-0', 'mistral-small-latest'],
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    keyUrl: 'https://console.x.ai',
    modelsUrl: 'https://docs.x.ai/docs/models',
    models: ['grok-4.7', 'grok-4.6', 'grok-4.3'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    modelsUrl: 'https://api-docs.deepseek.com/quick_start/pricing',
    main: true,
    models: ['deepseek-flash', 'deepseek-v4-pro'],
  },
  {
    id: 'zai',
    label: 'Z.ai GLM',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    modelsUrl: 'https://docs.z.ai/guides/overview/pricing',
    main: true,
    models: ['glm-5.4', 'glm-5.3', 'glm-5.3-flash', 'glm-5.3-flashx'],
  },
  {
    id: 'qwen',
    label: 'Alibaba Qwen',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    keyUrl: 'https://modelstudio.console.alibabacloud.com',
    modelsUrl: 'https://www.alibabacloud.com/help/en/model-studio/models',
    models: ['qwen4-max', 'qwen3.7-plus', 'qwen3.8-flash'],
  },
  {
    id: 'kimi',
    label: 'Moonshot Kimi',
    baseUrl: 'https://api.moonshot.ai/v1',
    keyUrl: 'https://platform.moonshot.ai/console/api-keys',
    modelsUrl: 'https://platform.moonshot.ai/docs/pricing/chat',
    models: ['kimi-k3.1-pro', 'kimi-k3'],
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    baseUrl: 'https://api.minimax.io/v1',
    keyUrl: 'https://platform.minimax.io/user-center/basic-information/interface-key',
    modelsUrl: 'https://platform.minimax.io/docs/guides/models-intro',
    models: ['MiniMax-M4', 'MiniMax-M4-Highspeed', 'MiniMax-M3.1-Flash', 'MiniMax-M3'],
  },
  {
    id: 'cohere',
    label: 'Cohere',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    keyUrl: 'https://dashboard.cohere.com/api-keys',
    modelsUrl: 'https://docs.cohere.com/docs/models',
    models: ['command-a-plus-05-2026', 'command-a-03-2025', 'command-r7b-12-2024'],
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
    main: true,
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    modelsUrl: 'https://console.groq.com/docs/models',
    models: ['openai/gpt-oss-120b'],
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
    models: ['gpt-oss-120b'],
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
