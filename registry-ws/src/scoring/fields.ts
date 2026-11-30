/** The 21 content fields of DOME schema v1.0.0, in display order. */
export const DOME_FIELDS = {
  dataset: ['provenance', 'splits', 'redundancy', 'availability'],
  optimization: [
    'algorithm',
    'meta',
    'encoding',
    'parameters',
    'features',
    'fitting',
    'regularization',
    'config',
  ],
  model: ['interpretability', 'output', 'duration', 'availability'],
  evaluation: ['method', 'measure', 'comparison', 'confidence', 'availability'],
} as const;

export type DomeSection = keyof typeof DOME_FIELDS;
export const DOME_SECTIONS = Object.keys(DOME_FIELDS) as DomeSection[];

/** Paths such as "dataset/provenance". */
export const DOME_FIELD_PATHS: readonly string[] = DOME_SECTIONS.flatMap((s) =>
  DOME_FIELDS[s].map((f) => `${s}/${f}`),
);

export type DomeContent = Record<DomeSection, Record<string, string>>;

export function emptyContent(): DomeContent {
  const content = {} as DomeContent;
  for (const s of DOME_SECTIONS)
    content[s] = Object.fromEntries(DOME_FIELDS[s].map((f) => [f, '']));
  return content;
}
