/**
 * What a person reads before they use the default model. Change the version with any change to the
 * words, so nobody runs on consent to an older text. Each fact was checked on 30 November 2026.
 */
export const CONSENT_VERSION = '2026-11-30.1';

export const DEFAULT_MODEL_FACTS = {
  provider: 'DeepSeek',
  company: 'Hangzhou DeepSeek Artificial Intelligence Co., Ltd.',
  country: 'China',
} as const;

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
