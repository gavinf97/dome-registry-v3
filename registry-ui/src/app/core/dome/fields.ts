import { SectionKey } from '../api/types';
import { isDetail, slotById, splitId } from './details';

/**
 * The 21 fields of DOME schema v1.0.0 as questions a person can read.
 * Keys keep the schema spelling. Labels use British spelling.
 */
export interface DomeField {
  code: string;
  /** `section/field`, as the API and Copilot write it. */
  path: string;
  section: SectionKey;
  key: string;
  label: string;
  question: string;
  help: string;
}

export interface DomeSection {
  key: SectionKey;
  letter: string;
  label: string;
  intro: string;
  fields: DomeField[];
}

type Row = [key: string, label: string, question: string, help: string];

function section(key: SectionKey, letter: string, label: string, intro: string, rows: Row[]): DomeSection {
  return {
    key,
    letter,
    label,
    intro,
    fields: rows.map(([field, fieldLabel, question, help], i) => ({
      code: `${letter}${i + 1}`,
      path: `${key}/${field}`,
      section: key,
      key: field,
      label: fieldLabel,
      question,
      help,
    })),
  };
}

export const DOME_SECTIONS: readonly DomeSection[] = [
  section('dataset', 'D', 'Data', 'The data used to train and test the method.', [
    ['availability', 'Data availability', 'Is the dataset publicly available?', 'Say yes or no. If yes, give a link or explain how to get access. If no, give the reason.'],
    ['provenance', 'Data source', 'Where did the data come from?', 'Name the source and its version, the number of samples and the classes. Say if the data were used in earlier work.'],
    ['redundancy', 'Redundancy', 'How was redundancy in the data handled?', 'Describe how similar samples were found and reduced, for example the sequence identity threshold.'],
    ['splits', 'Data splits', 'How were the data split?', 'Give the training, validation and test sets with their sizes, and any balancing between classes.'],
  ]),
  section('optimization', 'O', 'Optimisation', 'How the method was trained and tuned.', [
    ['algorithm', 'Algorithm', 'Which machine learning algorithm was used?', 'Name the algorithm, such as random forest or a convolutional neural network. Describe it briefly if it is new.'],
    ['features', 'Input features', 'Which input features were used?', 'Give the type and number of features, and how they were derived or selected.'],
    ['encoding', 'Data encoding', 'How were the data encoded for the model?', 'Describe how raw data became numbers, for example one-hot encoding or embeddings.'],
    ['config', 'Configuration', 'Are the hyperparameter settings reported?', 'Say yes or no. If yes, list the main hyperparameters and their final values.'],
    ['parameters', 'Parameters', 'How many parameters does the model have?', 'Give the number of learnable parameters. Write "Not reported" if the paper does not say.'],
    ['fitting', 'Fitting', 'How was overfitting checked?', 'Compare training and test performance, and say if overfitting was assessed or ruled out.'],
    ['regularization', 'Regularisation', 'Was regularisation used?', 'Describe the technique and its settings, for example dropout, L2 or early stopping. Write "No" if none was used.'],
    ['meta', 'Meta-learning', 'Was a meta-learning or ensemble strategy used?', 'Say yes or no. If yes, describe how the models were combined.'],
  ]),
  section('model', 'M', 'Model', 'What the model is and how to get it.', [
    ['availability', 'Model availability', 'Is the trained model publicly available?', 'Say if the weights, code or a web service are available, and give a link. If no, give the reason.'],
    ['interpretability', 'Interpretability', 'How interpretable is the model?', 'Say if it is transparent or a black box, and describe any method used to explain its predictions.'],
    ['output', 'Output', 'What does the model output?', 'For example a class, a probability or a score, with units.'],
    ['duration', 'Computing time', 'How much computing time and hardware did it need?', 'Give training or prediction time and the hardware. Write "Not reported" if the paper does not say.'],
  ]),
  section('evaluation', 'E', 'Evaluation', 'How performance was measured.', [
    ['availability', 'Evaluation availability', 'Are the evaluation results or code available?', 'Say yes or no. If yes, give a link to the results or the code that reproduces them.'],
    ['measure', 'Performance measures', 'Which performance measures were used?', 'List the measures, such as AUROC, MCC or F1. Explain the choice where it matters.'],
    ['method', 'Evaluation method', 'How was the method evaluated?', 'Describe the cross-validation, independent test set or other validation.'],
    ['comparison', 'Comparison', 'How does it compare with other methods?', 'List the methods it was compared with and the result.'],
    ['confidence', 'Confidence', 'How certain are the reported results?', 'Give confidence intervals, significance tests or standard deviations. Write "Not reported" if there are none.'],
  ]),
];

export const DOME_FIELDS: readonly DomeField[] = DOME_SECTIONS.flatMap((s) => s.fields);

const BY_PATH = new Map(DOME_FIELDS.map((f) => [f.path, f]));

export const PUBLICATION_LABELS: Record<string, string> = {
  title: 'Title',
  authors: 'Authors',
  journal: 'Journal',
  year: 'Year',
  doi: 'DOI',
  pmid: 'PubMed ID',
  pmcid: 'PubMed Central ID',
  tags: 'Tags',
};

export function fieldByPath(path: string): DomeField | undefined {
  return BY_PATH.get(normalisePath(path));
}

/** The API writes `dataset/splits`. Error paths may use dots. Both name the same field. */
export function normalisePath(path: string): string {
  return path.replace(/^\//, '').replaceAll('.', '/');
}

export function pathLabel(path: string): string {
  const clean = normalisePath(path);
  const field = BY_PATH.get(clean);
  if (field) return field.label;
  if (isDetail(clean)) {
    const { path, key } = splitId(clean);
    return `${BY_PATH.get(path)?.label ?? path}, ${slotById(clean)?.label.toLowerCase() ?? key}`;
  }
  const [group, key] = clean.split('/');
  if (group === 'publication' && key) return PUBLICATION_LABELS[key] ?? key;
  if (group === 'publication') return 'Publication details';
  return clean;
}

export function pathCode(path: string): string {
  return fieldByPath(path.split('#')[0])?.code ?? '';
}

export function contentValue(
  content: Record<string, Record<string, string>> | undefined,
  path: string,
): string {
  const [group, key] = normalisePath(path).split('/');
  return content?.[group]?.[key] ?? '';
}
