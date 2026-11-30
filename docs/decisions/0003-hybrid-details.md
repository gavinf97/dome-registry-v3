# 0003 Schema v1.0.0 with optional details

Date: 2026-11-30. Status: accepted on 30 November 2026. Being built.

## Idea

Each entry keeps the 21 text answers of schema v1.0.0, unchanged. Under each answer, a person may add structured details: yes or no, a number, a link, a licence. The details fill what v1 text cannot hold in a reusable form. They are a bridge, and can be retired when the next DOME schema arrives.

## Why it fits

The schema in `dome-registry-v2` sorts its content fields into 21 groups. Each group matches one v1 question, so every detail has one obvious place.

| v1 answer | Details proposed |
|---|---|
| dataset/provenance | Sources, points per class, regression points, used before |
| dataset/splits | Points in train and test, validation used, validation size, distributions differ, distributions plotted |
| dataset/redundancy | Split method, sets independent, how enforced, comparison of distributions |
| dataset/availability | Public, links, licences |
| optimization/algorithm | Class, new or known, reason if new |
| optimization/meta | Uses other predictors, which, independence |
| optimization/encoding | Method |
| optimization/parameters | Number, how chosen |
| optimization/features | Number, selection done, on training data only |
| optimization/fitting | More parameters than data, overfitting check, underfitting check |
| optimization/regularization | Used, techniques |
| optimization/config | Reported, links, licences |
| model/interpretability | Type, examples, explanation methods |
| model/output | Type, target variable |
| model/duration | Training time, inference time, hardware, energy |
| model/availability | Source code, executable, links, licences |
| evaluation/method | Methods |
| evaluation/measure | Metrics, whether they are representative |
| evaluation/comparison | Against public methods, against baselines, which |
| evaluation/confidence | Intervals, significance, values |
| evaluation/availability | Raw files, links, licences |

## Rules

1. Details are optional. An entry with none is complete.
2. The score stays at 21 and reads only the v1 text. Old and new entries stay comparable.
3. Yes or no questions have four answers: yes, no, not reported, not applicable. The v2 schemas mix these up. This follows the DOME 2.0 draft.
4. Numbers are numbers, links are checked as web addresses, and licences use SPDX ids.
5. Details are stored beside the v1 sections. The v1.0.0 export is unchanged and still validates. A second export adds the details.
6. The details schema has its own version and lives in `schema/details`. It is written from scratch, because the v2 sources contain misspelled keys and mixed types.
7. Versions, comparison, provenance, acceptance and Copilot treat a detail like any other answer.
8. Imported v1 entries start without details. Nobody's text is converted by guesswork.

## Sources

| Source | Use here |
|---|---|
| `dome-registry-v2/schema` (57 content fields, all 21 groups) | Proposed basis. Adds links, licences, hardware and energy |
| `dome-schema` v2.0.0 (46 fields) | Not used as basis. It has no links, and some keys are misspelled |
| DOME 2.0 question set, review version | Four-way answers now. The rest waits for that redesign |

## Decided

- The basis is the `dome-registry-v2` schema.
- Copilot drafts the 21 answers first. Drafting the details is a second step that a person may skip.
