/**
 * The guidelines word for word from dome-ml.org/guidelines, read on 17 December 2026.
 * Keep its spelling and order. Dashes of the source are written as escapes.
 * `path` is the question of a Registry entry that asks for the same.
 */
export interface Guideline {
  number: string;
  title: string;
  level: 'Requirement' | 'Recommendation';
  path: string;
  /** May hold `<sub>`. */
  questions: string[];
  why: string;
}

export interface GuidelinePart {
  key: string;
  letter: string;
  title: string;
  intro: string;
  items: Guideline[];
}

export const GUIDELINES: readonly GuidelinePart[] = [
  {
    key: 'data',
    letter: 'D',
    title: 'Data',
    intro: 'Guiding principles for ensuring the integrity, provenance, and utility of the data used for training and evaluation.',
    items: [
      {
        number: '1.1',
        title: 'Provenance',
        level: 'Requirement',
        path: 'dataset/provenance',
        questions: [
          'What is the source of the data (database, publication, direct experiment)?',
          'If data are in classes, how many data points are available in each class\u2014for example, total for the positive (N<sub>pos</sub>) and negative (N<sub>neg</sub>) cases?',
          'If regression, how many real value points are there?',
          'Has the dataset been previously used by other papers and/or is it recognized by the community?',
        ],
        why: 'Knowing the origin and composition of data is fundamental to assessing its quality, representativeness, and potential biases.',
      },
      {
        number: '1.2',
        title: 'Data splits',
        level: 'Requirement',
        path: 'dataset/splits',
        questions: [
          'How many data points are in the training and test sets?',
          'Was a separate validation set used, and if yes, how large was it?',
          'Are the distributions of data types in the training and test sets different?',
          'Are the distributions of data types in both training and test sets plotted?',
        ],
        why: 'Clear documentation of data splits ensures that performance metrics are calculated on appropriate, distinct subsets of data.',
      },
      {
        number: '1.3',
        title: 'Redundancy between data splits',
        level: 'Requirement',
        path: 'dataset/redundancy',
        questions: [
          'How were the sets split?',
          'Are the training and test sets independent?',
          'How was this enforced (for example, redundancy reduction to less than X% pairwise identity)?',
          'How does the distribution compare to previously published ML datasets?',
        ],
        why: 'Data leakage between training and test sets leads to over-optimistic performance estimates that fail to generalize to new data.',
      },
      {
        number: '1.4',
        title: 'Availability of data',
        level: 'Requirement',
        path: 'dataset/availability',
        questions: [
          'Are the data, including the data splits used, released in a public forum?',
          'If yes, where (for example, supporting material, URL) and how (license)?',
        ],
        why: 'Public access to data allows other researchers to verify results, reproduce experiments, and benchmark new methods fairly.',
      },
    ],
  },
  {
    key: 'optimization',
    letter: 'O',
    title: 'Optimization',
    intro: 'Guiding principles for the transparent and robust training of the model.',
    items: [
      {
        number: '2.1',
        title: 'Algorithm',
        level: 'Requirement',
        path: 'optimization/algorithm',
        questions: [
          'What is the ML algorithm class used?',
          'Is the ML algorithm new?',
          'If yes, why was it chosen over better known alternatives?',
        ],
        why: 'Justifying the algorithm choice helps the community understand the rationale and suitability of the method for the specific problem.',
      },
      {
        number: '2.2',
        title: 'Meta-predictions',
        level: 'Requirement',
        path: 'optimization/meta',
        questions: [
          'Does the model use data from other ML algorithms as input?',
          'If yes, which ones?',
          'Is it clear that training data of initial predictors and meta-predictor are independent of test data for the meta-predictor?',
        ],
        why: 'Improper handling of meta-predictions can introduce hidden data leakage, invalidating performance claims.',
      },
      {
        number: '2.3',
        title: 'Data encoding',
        level: 'Recommendation',
        path: 'optimization/encoding',
        questions: [
          'How were the data encoded and preprocessed for the ML algorithm?',
        ],
        why: 'Preprocessing steps can significantly impact model performance and must be documented for reproducibility.',
      },
      {
        number: '2.4',
        title: 'Parameters',
        level: 'Recommendation',
        path: 'optimization/parameters',
        questions: [
          'How many parameters (p) are used in the model?',
          'How was p selected?',
        ],
        why: 'The number of parameters relates to model complexity and the risk of overfitting, especially with limited data.',
      },
      {
        number: '2.5',
        title: 'Features',
        level: 'Recommendation',
        path: 'optimization/features',
        questions: [
          'How many features (f) are used as input?',
          'Was feature selection performed?',
          'If yes, was it performed using the training set only?',
        ],
        why: 'Feature selection must be isolated from the test set to prevent leakage and ensure unbiased evaluation.',
      },
      {
        number: '2.6',
        title: 'Fitting',
        level: 'Recommendation',
        path: 'optimization/fitting',
        questions: [
          'Is p much larger than the number of training points and/or is f large (for example, in classification is p ≫ (N<sub>pos</sub>+N<sub>neg</sub>) and/or f &gt; 100)?',
          'If yes, how was overfitting ruled out?',
          'Conversely, if the number of training points is much larger than p and/or f is small (for example, (N<sub>pos</sub>+N<sub>neg</sub>) ≫ p and/or f &lt; 5), how was underfitting ruled out?',
        ],
        why: 'Balancing model complexity with data availability is crucial to avoid models that memorize noise or fail to capture the signal.',
      },
      {
        number: '2.7',
        title: 'Regularization',
        level: 'Requirement',
        path: 'optimization/regularization',
        questions: [
          'Were any overfitting prevention techniques used (for example, early stopping using a validation set)?',
          'If yes, which ones?',
        ],
        why: 'Regularization techniques are essential for creating robust models that generalize well to unseen data.',
      },
      {
        number: '2.8',
        title: 'Availability of configuration',
        level: 'Recommendation',
        path: 'optimization/config',
        questions: [
          'Are the hyperparameter configurations, optimization schedule, model files and optimization parameters reported?',
          'If yes, where (for example, URL) and how (license)?',
        ],
        why: 'Full transparency of the training configuration allows others to replicate the training process exactly.',
      },
    ],
  },
  {
    key: 'model',
    letter: 'M',
    title: 'Model',
    intro: 'Guiding principles for the description and dissemination of the final model.',
    items: [
      {
        number: '3.1',
        title: 'Interpretability',
        level: 'Recommendation',
        path: 'model/interpretability',
        questions: [
          'Is the model black box or interpretable?',
          'If the model is interpretable, can you give clear examples of this?',
        ],
        why: 'Interpretability builds trust in the model\'s predictions and can provide scientific insights into the underlying biology.',
      },
      {
        number: '3.2',
        title: 'Output',
        level: 'Requirement',
        path: 'model/output',
        questions: [
          'Is the model classification or regression?',
        ],
        why: 'Clearly defining the output type sets the context for appropriate evaluation metrics and usage.',
      },
      {
        number: '3.3',
        title: 'Execution time',
        level: 'Recommendation',
        path: 'model/duration',
        questions: [
          'How much time does a single representative prediction require on a standard machine (for example, seconds on a desktop PC or high-performance computing cluster)?',
        ],
        why: 'Practical utility depends on computational efficiency; users need to know the resource requirements.',
      },
      {
        number: '3.4',
        title: 'Availability of software',
        level: 'Requirement',
        path: 'model/availability',
        questions: [
          'Is the source code released?',
          'Is a method to run the algorithm\u2014such as executable, web server, virtual machine or container instance\u2014released?',
          'If yes, where (for example, URL) and how (license)?',
        ],
        why: 'Accessible software is the primary way for the community to use and benefit from the developed model.',
      },
    ],
  },
  {
    key: 'evaluation',
    letter: 'E',
    title: 'Evaluation',
    intro: 'Guiding principles for the fair and comprehensive assessment of model performance.',
    items: [
      {
        number: '4.1',
        title: 'Evaluation method',
        level: 'Requirement',
        path: 'evaluation/method',
        questions: [
          'How was the method evaluated (for example cross-validation, independent dataset, novel experiments)?',
        ],
        why: 'The evaluation strategy determines the reliability of the performance estimates and their applicability to real-world scenarios.',
      },
      {
        number: '4.2',
        title: 'Performance measures',
        level: 'Requirement',
        path: 'evaluation/measure',
        questions: [
          'Which performance metrics are reported?',
          'Is this set representative (for example, compared to the literature)?',
        ],
        why: 'Selecting appropriate metrics prevents misleading conclusions, especially with imbalanced datasets.',
      },
      {
        number: '4.3',
        title: 'Comparison',
        level: 'Requirement',
        path: 'evaluation/comparison',
        questions: [
          'Was a comparison to publicly available methods performed on benchmark datasets?',
          'Was a comparison to simpler baselines performed?',
        ],
        why: 'Comparisons contextualize performance, showing whether the new method offers a genuine improvement over existing solutions.',
      },
      {
        number: '4.4',
        title: 'Confidence',
        level: 'Recommendation',
        path: 'evaluation/confidence',
        questions: [
          'Do the performance metrics have confidence intervals?',
          'Are the results statistically significant to claim that the method is superior to others and baselines?',
        ],
        why: 'Statistical significance tests and confidence intervals distinguish true improvements from random variations.',
      },
      {
        number: '4.5',
        title: 'Availability of evaluation',
        level: 'Recommendation',
        path: 'evaluation/availability',
        questions: [
          'Are the raw evaluation files (for example, assignments for comparison and baselines, statistical code, confusion matrices) available?',
          'If yes, where (for example, URL) and how (license)?',
        ],
        why: 'Sharing raw evaluation data enables deep verification and facilitates future meta-analyses.',
      },
    ],
  },
];
