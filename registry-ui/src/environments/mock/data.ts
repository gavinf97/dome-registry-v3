/**
 * Example data for looking at the site without a server. Every person, journal, paper and method
 * here is invented. Addresses use example.org and DOIs use the 10.5555 test prefix.
 */
import {
  Details,
  Account,
  AdminAccount,
  AdminJournal,
  Answer,
  Content,
  EntryDetail,
  Grant,
  ClaimRequest,
  JournalRequest,
  MyClaimRequest,
  Message,
  Person,
  Publication,
  Score,
  TrailEvent,
  VersionSummary,
  WorkingCopy,
} from '../../app/core/api/types';
import { DOME_FIELDS, DOME_SECTIONS } from '../../app/core/dome/fields';

export const NOTHING = 'Not enough information is available';

export const people: Record<'mara' | 'tomas' | 'ines' | 'kwame' | 'yuki' | 'lena', Person> = {
  mara: { id: 'acc-mara', name: 'Mara Lindqvist', orcid: '0000-0000-0000-0001' },
  tomas: { id: 'acc-tomas', name: 'Tomas Brennholt', orcid: '0000-0000-0000-0002' },
  ines: { id: 'acc-ines', name: 'Ines Calderari', orcid: '0000-0000-0000-0003' },
  kwame: { id: 'acc-kwame', name: 'Kwame Osafo' },
  yuki: { id: 'acc-yuki', name: 'Yuki Harada', orcid: '0000-0000-0000-0005' },
  lena: { id: 'acc-lena', name: 'A registered user' },
};

export const journals: AdminJournal[] = [
  { id: '9100001', name: 'Journal of Example Genomics', usesRegistry: true, observatoryName: 'Journal of Example Genomics', abbreviation: 'J Example Genom', issns: ['0000-0019', '0000-0027'], kind: 'journal', active: true, entries: 0, curators: [people.ines, people.kwame], alertMailbox: 'office@example.org' },
  { id: '9100002', name: 'Annals of Invented Bioinformatics', usesRegistry: true, abbreviation: 'Ann Invent Bioinform', issns: ['0000-0035'], kind: 'journal', active: true, entries: 0, curators: [people.yuki] },
  { id: '9100003', name: 'Imaginary Structural Biology', usesRegistry: false, abbreviation: 'Imag Struct Biol', issns: ['0000-0043', '0000-0051'], kind: 'journal', active: false, entries: 0, curators: [] },
  { id: '9100004', name: 'Example Letters in Medicine', usesRegistry: false, issns: ['0000-006X'], kind: 'journal', active: false, entries: 0, curators: [] },
  { id: '9100005', name: 'Fictional Proceedings of Computational Ecology', usesRegistry: false, issns: ['0000-0078'], kind: 'journal', active: false, entries: 0, curators: [] },
  { id: '9100006', name: 'Pretend Microbiology Reports', usesRegistry: false, issns: ['0000-0086'], kind: 'journal', active: false, entries: 0, curators: [] },
  { id: '9100007', name: 'Sample Archive of Plant Science', usesRegistry: false, issns: ['0000-0094'], kind: 'journal', active: false, entries: 0, curators: [] },
  { id: '9100008', name: 'Test Journal of Proteomics', usesRegistry: false, issns: ['0000-0108'], kind: 'journal', active: false, entries: 0, curators: [] },
];

interface Seed {
  id: string;
  title: string;
  authors: string;
  journal: number;
  year: string;
  published: string;
  missing: string[];
  ai?: boolean;
  flag?: string;
  v1?: boolean;
  /** Imported with no record of whether AI was used. */
  unrecorded?: boolean;
  versions?: number;
  hidden?: number;
  removed?: string;
  owner?: Person;
}

const seeds: Seed[] = [
  { id: 'kq7m2xd0aa', title: 'FoldMosaic: predicting disordered regions from protein language model embeddings', authors: 'Lindqvist M, Brennholt T, Osafo K', journal: 0, year: '2026', published: '2026-11-24', missing: ['optimization/parameters', 'model/duration', 'evaluation/confidence', 'dataset/redundancy'], ai: true, versions: 3, owner: people.mara },
  { id: 'b41ntz8w0q', title: 'A gradient boosted classifier for antimicrobial peptide activity in marine sponges', authors: 'Harada Y, Calderari I, Vantongeren P', journal: 1, year: '2026', published: '2026-11-19', missing: ['dataset/redundancy', 'optimization/fitting', 'optimization/meta'], versions: 1, owner: people.yuki },
  { id: 'r0s6jf3pvh', title: 'SplicePath: graph neural networks for cryptic splice site detection', authors: 'Osafo K, Lindqvist M', journal: 0, year: '2025', published: '2026-11-11', missing: ['model/duration'], versions: 2, hidden: 1, owner: people.kwame },
  { id: 'x9d1ayc5le', title: 'Estimating soil carbon from metagenomic profiles with random forests', authors: 'Brennholt T, Oyelaran F, Stenmark J', journal: 4, year: '2026', published: '2026-10-30', missing: ['optimization/encoding', 'optimization/parameters', 'optimization/regularization', 'evaluation/confidence', 'model/interpretability', 'evaluation/comparison'], ai: true, versions: 1, owner: people.tomas },
  { id: 'h3v8qb2mno', title: 'Transformer models for variant effect prediction in understudied kinases', authors: 'Calderari I, Harada Y, Deschamps N, Iwu C', journal: 1, year: '2025', published: '2026-10-21', missing: [], versions: 2, owner: people.ines },
  { id: 'u5c7kw4zte', title: 'Automated counting of mitotic figures in histology slides of canine tumours', authors: 'Stenmark J, Petrov-Hale A', journal: 3, year: '2025', published: '2026-10-08', missing: ['dataset/availability', 'dataset/redundancy', 'optimization/config', 'optimization/parameters', 'optimization/meta', 'model/availability', 'evaluation/availability', 'evaluation/confidence'], ai: true, versions: 1 },
  { id: 'm8e2rx6gsd', title: 'Leaf disease recognition across twelve crop species with few labelled images', authors: 'Iwu C, Lindqvist M, Oyelaran F', journal: 6, year: '2024', published: '2026-09-27', missing: ['dataset/redundancy', 'optimization/fitting', 'model/interpretability', 'evaluation/confidence'], versions: 1, owner: people.mara },
  { id: 'c2t9ph1vwa', title: 'Support vector machines for signal peptide cleavage in archaea', authors: 'Petrov-Hale A, Vantongeren P', journal: 2, year: '2019', published: '2024-03-12', missing: ['optimization/features', 'optimization/config', 'optimization/parameters', 'optimization/fitting', 'optimization/regularization', 'optimization/meta', 'model/availability', 'model/duration', 'evaluation/availability', 'evaluation/confidence', 'dataset/availability'], v1: true, versions: 1 },
  { id: 'n6f4sy7bku', title: 'Predicting protein solubility with an ensemble of shallow networks', authors: 'Deschamps N, Brennholt T', journal: 7, year: '2021', published: '2024-03-12', missing: ['dataset/splits', 'optimization/parameters', 'model/interpretability', 'model/duration', 'evaluation/confidence'], v1: true, versions: 2, owner: people.tomas },
  { id: 'z1w3dq9hxc', title: 'Cell type annotation from sparse single cell profiles by contrastive learning', authors: 'Oyelaran F, Harada Y, Iwu C', journal: 0, year: '2024', published: '2026-08-15', missing: ['optimization/parameters', 'optimization/meta'], versions: 1 },
  { id: 'e7a5lv0jrm', title: 'Forecasting phage host range from tail fibre sequences', authors: 'Vantongeren P, Calderari I', journal: 5, year: '2023', published: '2026-07-03', missing: ['dataset/redundancy', 'optimization/config', 'optimization/regularization', 'model/duration', 'evaluation/confidence', 'evaluation/availability'], removed: 'The authors found an error in the test set and are preparing a corrected paper.', versions: 1, owner: people.mara },
  { id: 'g0k8yn5ucp', title: 'Deep mutational scanning data improve stability prediction for membrane proteins', authors: 'Lindqvist M, Deschamps N', journal: 2, year: '2025', published: '2026-06-18', missing: ['model/duration', 'evaluation/confidence'], versions: 1, owner: people.mara },
  { id: 'w4b6xz2dfi', title: 'Classifying bat calls in field recordings with temporal convolution', authors: 'Stenmark J, Osafo K', journal: 4, year: '2022', published: '2024-03-12', missing: ['dataset/availability', 'optimization/features', 'optimization/fitting', 'optimization/parameters', 'model/interpretability', 'model/duration', 'evaluation/comparison'], v1: true, ai: true, flag: 'The journal retracted the paper because the test recordings were also used for training.', versions: 1 },
  { id: 'p3m1rc7qob', title: 'Antibody paratope prediction with equivariant message passing', authors: 'Harada Y, Petrov-Hale A, Lindqvist M', journal: 1, year: '2026', published: '2026-05-29', missing: ['dataset/redundancy'], ai: true, versions: 1 },
  { id: 'y8j5tg4nes', title: 'Detecting batch effects in metabolomics with variational autoencoders', authors: 'Iwu C, Stenmark J', journal: 7, year: '2023', published: '2026-05-06', missing: ['optimization/regularization', 'optimization/fitting', 'evaluation/confidence', 'model/availability'], versions: 1 },
  { id: 'd9l2vk6wuz', title: 'A linear model of drought response from hyperspectral leaf images', authors: 'Oyelaran F, Vantongeren P, Brennholt T', journal: 6, year: '2022', published: '2026-04-22', missing: ['optimization/encoding', 'optimization/meta', 'model/duration'], versions: 1 },
  { id: 'a6n0hx3fyt', title: 'Enzyme commission numbers from structure with a nearest neighbour search', authors: 'Calderari I, Osafo K', journal: 2, year: '2024', published: '2026-04-02', missing: ['optimization/parameters', 'optimization/regularization', 'optimization/fitting'], versions: 1 },
  { id: 't5q7wb1gjl', title: 'Triage of chest radiographs in small hospitals: a retrospective study', authors: 'Petrov-Hale A, Iwu C, Harada Y', journal: 3, year: '2025', published: '2026-03-17', missing: ['dataset/availability', 'model/availability', 'evaluation/availability', 'optimization/parameters', 'optimization/config'], ai: true, versions: 1 },
  { id: 'f2x4ce8mrv', title: 'Operon boundaries from expression and distance with logistic regression', authors: 'Deschamps N', journal: 5, year: '2018', published: '2024-03-12', missing: ['dataset/splits', 'optimization/encoding', 'optimization/fitting', 'optimization/parameters', 'model/availability', 'model/duration', 'evaluation/availability', 'evaluation/confidence', 'evaluation/comparison', 'optimization/meta', 'optimization/regularization', 'dataset/redundancy', 'model/interpretability'], v1: true, unrecorded: true, versions: 1 },
  { id: 's1y9ka5pqd', title: 'Learning protein interaction sites from evolutionary couplings', authors: 'Brennholt T, Lindqvist M, Calderari I', journal: 0, year: '2023', published: '2026-02-09', missing: ['optimization/meta', 'evaluation/confidence'], versions: 1, owner: people.tomas },
  { id: 'v7u3oz0chn', title: 'Predicting peptide retention time with recurrent networks', authors: 'Vantongeren P, Stenmark J', journal: 7, year: '2020', published: '2024-03-12', missing: ['dataset/redundancy', 'optimization/config', 'optimization/fitting', 'model/interpretability', 'evaluation/confidence', 'optimization/parameters'], v1: true, versions: 1 },
  { id: 'j4r8lm6tbe', title: 'Microbiome signatures of early kidney disease: a machine learning analysis', authors: 'Iwu C, Oyelaran F', journal: 3, year: '2026', published: '2026-01-28', missing: ['dataset/redundancy', 'optimization/parameters', 'model/duration', 'model/availability'], ai: true, versions: 1 },
];

/** Three ways to answer each question, so pages do not repeat one text. */
const texts: Record<string, [string, string, string]> = {
  'dataset/availability': ['Yes. The sequences and labels are at https://data.example.org/foldmosaic under CC BY 4.0.', 'Yes. Deposited at https://archive.example.org/sets/4471.', 'No. The images come from patients and cannot be shared. Access can be requested from the authors.'],
  'dataset/provenance': ['Proteins from the ExampleProt release of March 2025. 11,842 chains, of which 3,106 contain at least one disordered region of 10 residues or more. The set was used in two earlier studies.', '4,310 samples collected at 18 field sites between 2019 and 2022. Two classes, with 1,977 positive samples.', '2,640 records from a public registry, with 1,320 cases and 1,320 matched controls.'],
  'dataset/redundancy': ['Sequences were clustered at 25% identity, and clusters were kept within one split.', 'Samples from the same site were placed in one split. No sequence filter was applied.', 'Records of the same person were merged before the split.'],
  'dataset/splits': ['9,474 chains for training, 1,184 for validation and 1,184 for testing. Classes were balanced with weights in the loss.', '80% training and 20% test, stratified by site. Five folds inside the training set.', 'Training on 2016 to 2020 and testing on 2021 to 2023, so that the test set is later than all training data.'],
  'optimization/algorithm': ['A two layer bidirectional network on top of fixed protein language model embeddings.', 'Gradient boosted trees.', 'A convolutional network with residual blocks.'],
  'optimization/features': ['1,280 embedding dimensions for each residue. No feature selection was used.', '212 features chosen by recursive elimination inside the training folds.', 'The raw image, resized to 512 by 512 pixels.'],
  'optimization/encoding': ['Residues are represented by embeddings from a frozen language model, followed by layer normalisation.', 'Counts were log transformed and scaled to unit variance with statistics from the training set.', 'Pixel values were scaled to the range 0 to 1.'],
  'optimization/config': ['Yes. Learning rate 0.0003, batch size 32, hidden size 256 and dropout 0.2. The full configuration is in the repository.', 'Yes. 400 trees with a depth of 6 and a learning rate of 0.05.', 'Yes. Listed in the supplementary table 3 of the paper.'],
  'optimization/parameters': ['3.2 million trainable parameters.', 'About 400 trees with at most 64 leaves each.', '23.5 million trainable parameters.'],
  'optimization/fitting': ['Training and validation loss stay close. The test result is within 0.02 of the validation result.', 'Training accuracy is 0.94 and test accuracy is 0.89. The authors judge the difference to be small.', 'The gap between training and test is reported and discussed for each class.'],
  'optimization/regularization': ['Dropout of 0.2 and early stopping after 8 epochs without improvement.', 'Early stopping on the validation folds and a minimum leaf weight of 5.', 'Weight decay of 0.01 and image augmentation.'],
  'optimization/meta': ['No.', 'Yes. Five models from the folds are averaged.', 'No. A single model is used.'],
  'model/availability': ['Yes. Code and weights are at https://code.example.org/foldmosaic under the MIT licence.', 'The code is at https://code.example.org/boost. The trained model is not shared.', 'A web service is available at https://predict.example.org.'],
  'model/interpretability': ['Black box. Attention maps are shown for four proteins.', 'Partly transparent. The importance of each feature is reported.', 'Black box. Saliency maps were compared with the marks of two pathologists.'],
  'model/output': ['A probability of disorder for each residue.', 'Two classes, with a probability.', 'A score in the range 0 to 1, and a class at a threshold of 0.5.'],
  'model/duration': ['Training takes 4 hours on one GPU with 24 GB. Prediction takes about 0.1 seconds for each protein.', 'Training takes 20 minutes on 8 processor cores.', '31 hours of training on two GPUs.'],
  'evaluation/availability': ['Yes. Predictions for the test set are in the repository, with a script that computes every figure.', 'The test predictions are in supplementary file 2.', 'No.'],
  'evaluation/measure': ['AUROC, AUPRC, MCC and F1. AUPRC is reported because disordered residues are rare.', 'Accuracy, MCC, precision and recall for each class.', 'Sensitivity and specificity at a fixed threshold, and AUROC.'],
  'evaluation/method': ['One independent test set, clustered away from training data.', 'Five fold cross validation and a test set from three sites left out.', 'A temporal test set and an external test set from another hospital.'],
  'evaluation/comparison': ['Compared with four published predictors on the same test set. FoldMosaic has the highest AUPRC. Two of the four were trained on overlapping proteins.', 'Compared with logistic regression and a random forest. The gain over the random forest is 0.02 in MCC.', 'Compared with the readings of three radiologists.'],
  'evaluation/confidence': ['95% confidence intervals from 1,000 bootstrap samples of the test set.', 'Standard deviation over five folds.', 'Confidence intervals by the DeLong method for AUROC.'],
};

const quotes: Record<string, { quote: string; page: number } | undefined> = {
  'dataset/availability': { quote: 'All sequences and residue labels are available under a CC BY 4.0 licence at the address given in the data statement.', page: 11 },
  'dataset/provenance': { quote: 'We collected 11,842 chains, 3,106 of which contain at least one disordered region of ten residues or more.', page: 3 },
  'dataset/splits': { quote: 'The data were divided into training (9,474), validation (1,184) and test (1,184) chains.', page: 4 },
  'optimization/algorithm': { quote: 'Our predictor is a two layer bidirectional network that reads frozen language model embeddings.', page: 4 },
  'optimization/features': { quote: 'Each residue is described by the 1,280 dimensions of the final embedding layer.', page: 4 },
  'optimization/encoding': { quote: 'Embeddings are passed through layer normalisation without further scaling.', page: 5 },
  'optimization/config': { quote: 'We used a learning rate of 3e-4, a batch size of 32, 256 hidden units and dropout of 0.2.', page: 5 },
  'optimization/fitting': { quote: 'Training and validation loss remained close throughout, and test performance was within 0.02 of validation.', page: 7 },
  'optimization/regularization': { quote: 'Training stopped after eight epochs without improvement on the validation set.', page: 5 },
  'model/availability': { quote: 'Source code and trained weights are released under the MIT licence.', page: 11 },
  'model/interpretability': { quote: 'We inspected attention maps for four proteins with known disordered regions.', page: 9 },
  'model/output': { quote: 'For every residue the model returns the probability that it is disordered.', page: 4 },
  'evaluation/measure': { quote: 'Because disordered residues are rare, we report the area under the precision recall curve next to AUROC, MCC and F1.', page: 6 },
  'evaluation/method': { quote: 'Performance was measured once on a held out set that shares no cluster with the training data.', page: 6 },
  'evaluation/comparison': { quote: 'FoldMosaic reached the highest AUPRC of the five predictors we compared.', page: 8 },
};

export function draftFor(path: string, index: number, missing: readonly string[]) {
  const found = !missing.includes(path);
  const quote = found ? quotes[path] : undefined;
  return {
    path,
    value: found ? texts[path][index % 3] : NOTHING,
    quote: quote?.quote ?? (found && index % 3 ? 'The procedure is described in the methods section.' : null),
    page: quote?.page ?? (found && index % 3 ? 5 : null),
    quoteVerified: !!quote,
  };
}

export function emptyContent(): Content {
  return Object.fromEntries(
    DOME_SECTIONS.map((s) => [s.key, Object.fromEntries(s.fields.map((f) => [f.key, '']))]),
  ) as Content;
}

/** A stand-in for the score the API computes. */
const isBlank = (value: string | undefined): boolean => {
  const text = value?.trim().toLowerCase();
  return !text || text === NOTHING.toLowerCase() || text === 'not reported';
};

/** The paths that the API says the score does not count. */
export const unreportedOf = (content: Content): string[] =>
  DOME_SECTIONS.flatMap((s) => s.fields.filter((f) => isBlank(content[s.key][f.key])).map((f) => f.path));

export function scoreOf(content: Content): Score {
  const sections: Score['sections'] = {};
  let total = 0;
  for (const s of DOME_SECTIONS) {
    const done = s.fields.filter((f) => !isBlank(content[s.key][f.key])).length;
    sections[s.key] = { done, skip: s.fields.length - done };
    total += done;
  }
  return { version: 2, total, max: 21, sections };
}

function contentFor(seed: Seed, i: number, version: number, last: number): Content {
  const content = emptyContent();
  // Earlier versions answer a few questions fewer, so that comparing shows something.
  const extra = DOME_FIELDS.map((f) => f.path).filter((p) => !seed.missing.includes(p));
  const cut = (last - version) * 2;
  for (const f of DOME_FIELDS) {
    const missing = seed.missing.includes(f.path);
    content[f.section][f.key] = missing
      ? seed.ai
        ? NOTHING
        : ''
      : version < last && extra.indexOf(f.path) % 7 === 2
        ? texts[f.path][i % 3].split('. ')[0] + '.'
        : texts[f.path][i % 3];
  }
  for (const path of extra.slice(extra.length - cut)) {
    const [s, k] = path.split('/');
    content[s as keyof Content][k] = '';
  }
  return content;
}

function provenanceFor(seed: Seed): Record<string, Answer> {
  return Object.fromEntries(
    DOME_FIELDS.map((f, i) => {
      if (seed.v1) return [f.path, { source: 'v1_import', accepted: true } as Answer];
      if (!seed.ai) return [f.path, { source: 'manual', accepted: true } as Answer];
      const q = quotes[f.path];
      const missing = seed.missing.includes(f.path);
      return [
        f.path,
        {
          source: i === 8 ? 'manual' : i === 12 ? 'curator' : 'copilot',
          accepted: true,
          model: 'deepseek-flash',
          promptVersion: 'ifca-e157c7b/p2.5',
          edited: i % 5 === 1,
          ...(q && !missing ? { quote: q.quote, page: q.page, quoteVerified: true } : { quoteVerified: false }),
        } as Answer,
      ];
    }),
  );
}

/** Details of the first example entry. */
export const exampleDetails: Details = {
  'dataset/provenance': { sources: ['ExampleProt, release of March 2025', 'Example disorder set'], usedBefore: 'yes' },
  'dataset/splits': { trainTestPoints: 'training 9,474, test 1,184', validationUsed: 'yes', validationPoints: 1184 },
  'dataset/availability': { isPublic: 'yes', links: ['https://data.example.org/foldmosaic'], licences: ['CC-BY-4.0'] },
  'optimization/regularization': { used: 'yes', techniques: ['dropout', 'early stopping'] },
  'model/availability': { links: ['https://code.example.org/foldmosaic', 'https://models.example.org/foldmosaic'], licences: ['MIT'] },
  'evaluation/confidence': { hasIntervals: 'not_reported' },
};

const detailOrigins: Record<string, Answer> = {
  'dataset/splits#validationUsed': { source: 'copilot', accepted: true, quote: 'A validation set of 1,184 chains was held out.', page: 4, quoteVerified: true },
  'dataset/splits#validationPoints': { source: 'copilot', accepted: true, quote: 'A validation set of 1,184 chains was held out.', page: 4, quoteVerified: true },
  'dataset/splits#trainTestPoints': { source: 'manual', accepted: true },
};

export interface MockEntry {
  detail: EntryDetail;
  contents: Map<number, Content>;
  trail: TrailEvent[];
  ownerId: string | null;
}

export const entries: MockEntry[] = seeds.map((seed, i) => {
  const last = seed.versions ?? 1;
  const journal = journals[seed.journal];
  const contents = new Map<number, Content>();
  const versions: VersionSummary[] = [];
  const trail: TrailEvent[] = [];
  const published = new Date(`${seed.published}T10:24:00Z`);
  const at = (v: number) => new Date(published.getTime() - (last - v) * 47 * 86_400_000);
  const owner = seed.owner ?? people.lena;

  trail.push(
    seed.v1
      ? { seq: 1, at: at(1).toISOString(), actor: null, role: 'system', action: 'imported', version: 1, changedFields: [] }
      : { seq: 1, at: new Date(at(1).getTime() - 9 * 86_400_000).toISOString(), actor: owner, role: 'owner', action: 'created', changedFields: [] },
  );
  for (let v = 1; v <= last; v++) {
    const content = contentFor(seed, i, v, last);
    contents.set(v, content);
    versions.push({
      version: v,
      publishedAt: at(v).toISOString(),
      by: owner,
      changeNote: v === 1 ? (seed.v1 ? 'Imported from Registry v1.' : 'First version.') : v === last ? 'Added the evaluation code and confidence details.' : 'Corrected the data split.',
      score: scoreOf(content),
      schemaVersion: '1.0.0',
      hidden: seed.hidden === v,
      hiddenReason: seed.hidden === v ? 'It named a collaborator who had not agreed.' : undefined,
    });
    if (!(seed.v1 && v === 1)) {
      trail.push({ seq: trail.length + 1, at: new Date(at(v).getTime() - 3 * 86_400_000).toISOString(), actor: owner, role: 'owner', action: 'submitted', changedFields: v > 1 ? ['evaluation/confidence', 'model/availability'] : [] });
      trail.push({ seq: trail.length + 1, at: at(v).toISOString(), actor: people.ines, role: 'curator', action: 'published', version: v, changedFields: [], scoreBefore: v > 1 ? versions[v - 2].score.total : undefined, scoreAfter: versions[v - 1].score.total });
    }
  }
  if (seed.hidden) {
    trail.push({ seq: trail.length + 1, at: new Date(published.getTime() + 86_400_000).toISOString(), actor: people.ines, role: 'curator', action: 'version-hidden', version: seed.hidden, changedFields: [], reason: 'It named a collaborator who had not agreed.' });
  }
  const publication: Publication = {
    title: seed.title,
    authors: seed.authors,
    journal: journal.name,
    year: seed.year,
    // Several imports hold words in place of a DOI.
    doi: seed.id === 'n6f4sy7bku' ? 'DOI pending' : `10.5555/example.${2031 + i * 7}`,
    pmid: i % 3 === 2 ? '' : `9000${1204 + i}`,
    pmcid: i % 4 === 0 ? `PMC900${1204 + i}` : '',
    tags: [],
  };
  journal.entries += seed.removed ? 0 : 1;
  const content = contents.get(last)!;
  return {
    contents,
    trail,
    ownerId: seed.owner?.id ?? null,
    detail: {
      id: seed.id,
      title: seed.title,
      authors: seed.authors,
      journal: journal.name,
      journalRef: { id: journal.id, name: journal.name },
      year: seed.year,
      doi: publication.doi,
      doiUrl: publication.doi.startsWith('10.') ? `https://doi.org/${publication.doi}` : undefined,
      score: scoreOf(content),
      isAiGenerated: seed.unrecorded ? null : (seed.ai ?? false),
      authorship: seed.unrecorded || seed.ai ? 'ai' : 'human',
      publishedAt: published.toISOString(),
      updatedAt: published.toISOString(),
      version: last,
      status: seed.removed ? 'removed' : 'published',
      publication,
      content,
      unreported: unreportedOf(content),
      details: i === 0 ? structuredClone(exampleDetails) : {},
      detailsVersion: '0.1.0',
      provenance: { ...provenanceFor(seed), ...(i === 0 ? detailOrigins : {}) },
      versions,
      flag: seed.flag ? { kind: 'retracted', at: '2026-10-02T08:00:00Z', reason: seed.flag, role: 'curator', by: people.ines } : undefined,
      schemaVersion: '1.0.0',
      owner,
      importedFromV1: !!seed.v1,
      can: {},
    },
  };
});

const newPaper: Publication = {
  title: 'TideNet: predicting harmful algal blooms from coastal sensor arrays',
  authors: 'Lindqvist M, Stenmark J, Iwu C',
  journal: journals[0].name,
  year: '2026',
  doi: '10.5555/example.4410',
  pmid: '90004410',
  pmcid: '',
  tags: [],
};

function copilotDraft(acceptedUpTo: number): Pick<WorkingCopy, 'content' | 'details' | 'detailsVersion' | 'provenance' | 'score'> {
  const content = emptyContent();
  const provenance: Record<string, Answer> = {};
  DOME_FIELDS.forEach((f, i) => {
    const d = draftFor(f.path, 0, ['optimization/parameters', 'dataset/redundancy', 'evaluation/confidence']);
    content[f.section][f.key] = d.value;
    provenance[f.path] = {
      source: 'copilot',
      accepted: i < acceptedUpTo,
      edited: i === 2,
      model: 'deepseek-flash',
      promptVersion: 'large@1.0.0',
      quote: d.quote,
      page: d.page,
      quoteVerified: d.quoteVerified,
    };
  });
  return { content, details: {}, detailsVersion: '0.1.0', provenance, score: scoreOf(content) };
}

export interface MockWorking {
  copy: WorkingCopy;
  ownerId: string;
  submitter: Person | null;
  submittedAt?: string;
  updatedAt: string;
  assignedTo?: Person;
  notes: Message[];
  withdrawalRequested?: { reason: string };
}

function workingFrom(entry: MockEntry, state: WorkingCopy['state'], change: (c: Content) => void, note: string): WorkingCopy {
  const content = structuredClone(entry.detail.content);
  change(content);
  return {
    id: entry.detail.id,
    rev: 7,
    state,
    publication: structuredClone(entry.detail.publication),
    content,
    details: structuredClone(entry.detail.details),
    detailsVersion: '0.1.0',
    provenance: structuredClone(entry.detail.provenance),
    score: scoreOf(content),
    changeNote: note,
    journalRef: entry.detail.journalRef,
    journalSource: 'identifier',
    duplicates: [],
    publishedVersion: entry.detail.version,
    problems: [],
    can: {},
    messages: [],
  };
}

const note = (id: string, from: Person, audience: Message['audience'], text: string, at: string): Message => ({ id, from, audience, text, at });

export const workings: MockWorking[] = [
  {
    ownerId: people.mara.id,
    submitter: people.mara,
    updatedAt: '2026-11-29T16:20:00Z',
    notes: [],
    copy: {
      id: 'q2draft0aa',
      rev: 4,
      state: 'draft',
      publication: newPaper,
      ...copilotDraft(8),
      changeNote: '',
      journalRef: { id: journals[0].id, name: journals[0].name },
      journalSource: 'identifier',
      duplicates: [],
      problems: [],
      can: {},
      messages: [],
    },
  },
  {
    ownerId: people.mara.id,
    submitter: people.mara,
    updatedAt: '2026-11-21T09:05:00Z',
    notes: [note('m1', people.ines, 'owner', 'Please say how training and test proteins were separated. The answer to D4 gives sizes only.', '2026-11-21T09:05:00Z')],
    copy: {
      id: 'q3back0bb1',
      rev: 12,
      state: 'draft',
      publication: { ...newPaper, title: 'Predicting metal binding sites with sequence and contact features', doi: '10.5555/example.4417', authors: 'Lindqvist M, Deschamps N' },
      ...copilotDraft(21),
      changeNote: '',
      journalRef: { id: journals[0].id, name: journals[0].name },
      journalSource: 'identifier',
      duplicates: [],
      problems: [],
      can: {},
      messages: [note('m1', people.ines, 'owner', 'Please say how training and test proteins were separated. The answer to D4 gives sizes only.', '2026-11-21T09:05:00Z')],
      returned: { at: '2026-11-21T09:05:00Z', from: people.ines, text: 'Please say how training and test proteins were separated. The answer to D4 gives sizes only.' },
    },
  },
  {
    ownerId: people.tomas.id,
    submitter: people.tomas,
    submittedAt: '2026-11-18T11:00:00Z',
    updatedAt: '2026-11-18T11:00:00Z',
    assignedTo: people.ines,
    notes: [
      note('n1', people.kwame, 'reviewers', 'The new AUPRC matches table 2. I have not checked the confidence intervals.', '2026-11-20T14:12:00Z'),
    ],
    copy: workingFrom(
      entries[19],
      'submitted',
      (c) => {
        c.evaluation['confidence'] = '95% confidence intervals from 1,000 bootstrap samples of the test set.';
        c.evaluation['comparison'] = 'Compared with four published predictors on the same test set. The method has the second highest AUPRC. Two of the four were trained on overlapping proteins.';
        c.optimization['meta'] = 'Yes. Five models from the folds are averaged.';
        c.dataset['splits'] = '9,474 chains for training, 1,184 for validation and 1,184 for testing, divided by cluster. Classes were balanced with weights in the loss.';
      },
      'Added confidence intervals and corrected the comparison after a reader wrote to us.',
    ),
  },
  {
    ownerId: people.yuki.id,
    submitter: people.yuki,
    submittedAt: '2026-11-26T08:40:00Z',
    updatedAt: '2026-11-26T08:40:00Z',
    notes: [],
    copy: {
      id: 'q4new0cc2',
      rev: 5,
      state: 'submitted',
      publication: { ...newPaper, title: 'Ranking candidate enhancers with a long context model', authors: 'Harada Y, Iwu C', doi: '10.5555/example.4431' },
      ...copilotDraft(21),
      changeNote: 'First version. Drafted with Copilot and checked against the paper.',
      journalRef: { id: journals[0].id, name: journals[0].name },
      journalSource: 'identifier',
      duplicates: [{ id: 'z1w3dq9hxc', title: 'Cell type annotation from sparse single cell profiles by contrastive learning', relation: 'other' }],
      problems: [],
      can: {},
      messages: [],
    },
  },
  {
    ownerId: people.kwame.id,
    submitter: people.kwame,
    submittedAt: '2026-11-30T07:15:00Z',
    updatedAt: '2026-11-30T07:15:00Z',
    notes: [],
    copy: {
      ...workingFrom(entries[2], 'submitted', (c) => { c.model['duration'] = 'Training takes 6 hours on one GPU with 16 GB.'; }, 'Added the computing time.'),
    },
  },
  {
    ownerId: '',
    submitter: null,
    updatedAt: '2026-11-25T10:00:00Z',
    notes: [],
    withdrawalRequested: { reason: 'The journal retracted the paper.' },
    copy: workingFrom(entries[9], 'published', () => undefined, ''),
  },
];



workings.push({
  ownerId: people.mara.id,
  submitter: people.mara,
  updatedAt: '2026-11-28T11:30:00Z',
  notes: [],
  copy: {
    id: 'q5empty0dd',
    rev: 1,
    state: 'draft',
    publication: { ...newPaper, title: 'Counting seabird nests in aerial images with a small detector', doi: '10.5555/example.4460', authors: 'Lindqvist M, Iwu C' },
    content: emptyContent(),
    details: {},
    detailsVersion: '0.1.0',
    provenance: {},
    score: scoreOf(emptyContent()),
    changeNote: '',
    journalRef: { id: journals[0].id, name: journals[0].name },
    journalSource: 'identifier',
    duplicates: [],
    problems: [],
    can: {},
    messages: [],
  },
});

export const accounts: Record<string, Account> = {
  author: {
    id: people.mara.id, name: people.mara.name, showName: false, orcid: people.mara.orcid, email: 'mara@example.org', emailConfirmed: true, alerts: 'immediate',
    identities: [{ provider: 'orcid', linkedAt: '2026-03-04T10:00:00Z', issuer: 'https://orcid.example.org', subject: '0000-0000-0000-0001' }], isAdmin: false, curatorOf: [],
  },
  curator: {
    id: people.ines.id, name: people.ines.name, showName: true, orcid: people.ines.orcid, email: 'ines@example.org', emailConfirmed: true, alerts: 'daily',
    identities: [{ provider: 'orcid', linkedAt: '2026-02-11T10:00:00Z', issuer: 'https://orcid.example.org', subject: '0000-0000-0000-0003' }, { provider: 'lslogin', linkedAt: '2026-05-20T10:00:00Z', issuer: 'https://login.example.org/', subject: 'ines@login.example.org' }], isAdmin: false,
    curatorOf: [{ id: journals[0].id, name: journals[0].name }],
  },
  admin: {
    id: 'acc-admin', name: 'Rowan Ellery', showName: false, email: 'rowan@example.org', emailConfirmed: false, alerts: 'off',
    identities: [{ provider: 'keycloak', linkedAt: '2026-01-07T10:00:00Z', issuer: 'http://localhost:8181/realms/dome', subject: 'admin-1' }], isAdmin: true, curatorOf: [],
  },
};

const account = (person: Person, email: string | undefined, lastLoginAt: string | null, over: Partial<AdminAccount> = {}): AdminAccount => ({
  ...person, email, emailConfirmed: !!email, suspended: false, providers: ['orcid'], createdAt: '2026-01-20T09:00:00Z', lastLoginAt, isAdmin: person.id === 'acc-admin', curatorOf: [], entries: entries.filter((e) => e.ownerId === person.id).length, ...over,
});

export const adminAccounts: AdminAccount[] = [
  account({ id: 'acc-admin', name: 'Rowan Ellery' }, 'rowan@example.org', '2026-11-30T08:00:00Z', { providers: ['keycloak'], emailConfirmed: false }),
  account(people.ines, 'ines@example.org', '2026-11-29T17:40:00Z', { providers: ['orcid', 'lslogin'], curatorOf: [{ id: journals[0].id, name: journals[0].name }] }),
  account(people.kwame, undefined, '2026-11-30T07:15:00Z', { providers: ['orcid', 'lslogin'], curatorOf: [{ id: journals[0].id, name: journals[0].name }] }),
  account(people.yuki, 'yuki@example.org', '2026-11-26T08:40:00Z', { curatorOf: [{ id: journals[1].id, name: journals[1].name }] }),
  account(people.mara, 'mara@example.org', '2026-11-29T16:20:00Z'),
  account(people.tomas, 'tomas@example.org', '2026-11-18T11:00:00Z'),
  account({ id: 'acc-piet', name: 'Piet Vantongeren' }, undefined, '2026-08-02T12:00:00Z', { suspended: true }),
];

const admin: Person = { id: 'acc-admin', name: 'A registered user' };
export const grants: Record<string, Grant[]> = {
  [journals[0].id]: [
    { id: 'g1', journalId: journals[0].id, account: people.ines, grantedBy: admin, grantedAt: '2026-02-12T09:00:00Z', state: 'live', valid: true },
    { id: 'g2', journalId: journals[0].id, account: people.kwame, grantedBy: admin, grantedAt: '2026-09-01T09:00:00Z', endsAt: '2027-03-31T20:00:00Z', state: 'live', valid: true },
    { id: 'g4', journalId: journals[0].id, account: people.tomas, grantedBy: admin, grantedAt: '2026-01-10T09:00:00Z', endsAt: '2026-06-30T20:00:00Z', state: 'ended', valid: false },
  ],
  [journals[1].id]: [
    { id: 'g3', journalId: journals[1].id, account: people.yuki, grantedBy: admin, grantedAt: '2026-06-15T09:00:00Z', state: 'live', valid: true },
  ],
  [journals[2].id]: [
    { id: 'g5', journalId: journals[2].id, account: people.kwame, grantedBy: admin, grantedAt: '2026-10-02T09:00:00Z', state: 'live', valid: true },
  ],
};

export const journalRequests: JournalRequest[] = [
  { id: 'jr1', name: 'Invented Conference on Machine Learning for Oceans', url: 'https://conference.example.org', entryId: 'q4new0cc2', requestedBy: people.mara, createdAt: '2026-11-27T10:12:00Z', state: 'open' },
  { id: 'jr2', name: 'Quarterly of Made Up Immunology', issn: '0000-0124', requestedBy: people.tomas, createdAt: '2026-11-22T15:30:00Z', state: 'open' },
];

/** Requests to take over an entry. Names and iDs are invented. */
export const claimRequests: ClaimRequest[] = [
  {
    id: 'cr1', state: 'open', createdAt: '2026-11-29T09:40:00Z',
    message: 'I am the second author and wrote the model section. The first author has left the lab.',
    requester: { ...people.yuki, orcid: '0000-0002-1825-0097' },
    entry: { id: 'z1w3dq9hxc', title: 'Cell type annotation from sparse single cell profiles by contrastive learning', authors: 'Oyelaran F, Harada Y, Iwu C', owner: people.ines, locked: false, removed: false },
    hints: { nameInAuthors: true, orcidInAuthors: true, orcidIsV1Owner: false },
  },
  {
    id: 'cr2', state: 'open', createdAt: '2026-11-26T16:05:00Z', message: '',
    requester: { ...people.kwame, orcid: null },
    entry: { id: 'c2t9ph1vwa', title: 'Support vector machines for signal peptide cleavage in archaea', authors: 'Petrov-Hale A, Vantongeren P', owner: null, locked: false, removed: false },
    hints: { nameInAuthors: false, orcidInAuthors: false, orcidIsV1Owner: false },
  },
  {
    id: 'cr3', state: 'declined', createdAt: '2026-11-12T11:00:00Z', decidedAt: '2026-11-13T08:30:00Z', decidedBy: people.lena,
    reason: 'The author list does not name you, so ask the first author to write to us.', message: 'I run this group.',
    requester: { ...people.tomas, orcid: null },
    entry: { id: 'kq7m2xd0aa', title: 'FoldMosaic: predicting disordered regions from protein language model embeddings', authors: 'Lindqvist M, Brennholt T, Osafo K', owner: people.mara, locked: false, removed: false },
    hints: { nameInAuthors: false, orcidInAuthors: false, orcidIsV1Owner: false },
  },
];

/** The signed-in author's own requests. */
export const myClaimRequests: MyClaimRequest[] = [
  { id: 'cr9', entry: { id: 'z1w3dq9hxc', title: 'Cell type annotation from sparse single cell profiles by contrastive learning' }, state: 'open', createdAt: '2026-11-29T09:40:00Z' },
];

export const tokens = [
  { id: 't1', name: 'Agent skill on my laptop', expiresAt: '2026-12-20T10:00:00Z', lastUsedAt: '2026-11-28T10:00:00Z' },
];
