/**
 * What a person reads before they use a built-in model or their own. Change the version with any change to the
 * words, so nobody runs on consent to an older text. The DeepSeek facts were checked on 30 November 2026 and
 * the AI4EOSC facts on 17 December 2026.
 */
export const CONSENT_VERSION = '2026-12-17.1';

/** The built-in models, in the order the page shows them. */
export const BUILTIN_IDS = ['deepseek', 'ai4eosc'] as const;
export type BuiltinId = (typeof BUILTIN_IDS)[number];

export interface BuiltinFacts {
  provider: string;
  company: string;
  country: string;
  /** A model with a price counts against the daily budget. */
  priced: boolean;
  disclosure: readonly string[];
}

export const DISCLOSURE: readonly string[] = [
  'The default model is DeepSeek Flash. Hangzhou DeepSeek Artificial Intelligence Co., Ltd. runs it, in China.',
  'The text of your paper is sent to that company. Its privacy policy of 10 February 2026 says it processes and stores personal data in China.',
  'Its platform terms, in effect since 29 April 2026, do not exclude the use of what you send to train models.',
  'It gives no fixed period after which it deletes data.',
  'The law of mainland China governs its terms.',
  'The Registry removes email addresses from the text before sending it. Author names and other details in the paper stay in the text.',
  'Do not send a confidential paper or one under review. Use your own model or the agent skill for those.',
  'Copilot makes mistakes. Check every answer against the paper before you accept it.',
  'These facts were checked on 30 November 2026.',
];

export const AI4EOSC_DISCLOSURE: readonly string[] = [
  'The AI4EOSC model is a Mistral model, with a Qwen model that finds the passages of your paper to read. The AI4EOSC initiative runs both on European research infrastructure, coordinated by IFCA-CSIC in Santander, Spain.',
  'The text of your paper is sent to that service in passages. Its privacy policy says the API stores nothing sent to it, apart from server logs of the address, time, length, size and errors of each request.',
  'Its documentation says that prompts and documents are never used to train models and never sent to commercial providers, though this is not part of its legal terms.',
  'Its privacy policy follows the EU General Data Protection Regulation and names the data protection officer of CSIC as the contact.',
  'This model reads the passages closest to each question rather than the whole paper, so it can miss details.',
  'The Registry removes email addresses from the text before sending it. Author names and other details in the paper stay in the text.',
  'Do not send a confidential paper or one under review. Use your own model or the agent skill for those.',
  'Copilot makes mistakes. Check every answer against the paper before you accept it.',
  'These facts were checked on 17 December 2026.',
];

export const BUILTINS: Readonly<Record<BuiltinId, BuiltinFacts>> = {
  deepseek: {
    provider: 'DeepSeek',
    company: 'Hangzhou DeepSeek Artificial Intelligence Co., Ltd.',
    country: 'China',
    priced: true,
    disclosure: DISCLOSURE,
  },
  ai4eosc: {
    provider: 'AI4EOSC',
    company: 'IFCA-CSIC for the AI4EOSC initiative',
    country: 'Spain',
    priced: false,
    disclosure: AI4EOSC_DISCLOSURE,
  },
};

/** An old page or script may still send `default`, which meant DeepSeek. */
export const builtinOf = (choice: string): BuiltinId | undefined =>
  choice === 'default'
    ? 'deepseek'
    : (BUILTIN_IDS as readonly string[]).includes(choice)
      ? (choice as BuiltinId)
      : undefined;

/** The page names the host of the address beside these, and the record of the run keeps it. */
export const OWN_DISCLOSURE: readonly string[] = [
  'The text of your paper is sent to the host of the address you give, under the terms you have with the company that runs it.',
  'The Registry does not check who runs that host, so use an address you trust.',
  'The Registry removes email addresses from the text before sending it. Author names and other details in the paper stay in the text.',
  'Your key is used for this run only and is never stored or logged.',
  'The name of the host is kept with the run and shown, with the model, beside each answer you add from it.',
  'Copilot makes mistakes. Check every answer against the paper before you accept it.',
];
