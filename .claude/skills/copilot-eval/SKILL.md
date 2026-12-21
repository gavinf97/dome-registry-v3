---
name: copilot-eval
description: Measure how well DOME Copilot drafts answers, by comparing it with published entries that a person has checked. Use for "evaluate Copilot", "test the prompts", "is the new model better", "thinking on or off", or before a change to the prompt wrapper, the default model or the quote check. Spends money, so it stops for approval.
---

# Copilot evaluation

Model calls cost money and send the paper to the provider. Do steps 1 to 4, then stop. Continue only after the maintainer answers in the current conversation. An approval covers one run of the listed papers.

## Before the stop

1. Choose the papers. Take published entries that a person filled in or corrected, with an open access PDF and an open licence. Leave out imports that nobody checked and entries drafted by Copilot. Use 10 papers for a first look and 30 for a decision. Mix journals, years and short and long papers. Never use a paper under review.
2. Set aside about a third before you look at any result. Change prompts on the rest. Use the set aside papers once, at the end.
3. Check prices on the provider's page and compare them with `registry-copilot/copilot/models.json`. Update `checkedOn` if you checked them.
4. Work out the most it can cost: papers x arms x `maxCostUsd`. Use at most 0.20 USD for one paper. Show the list of papers, the arms, the model, where the data goes and the total. **Stop here and ask.**

## The run

5. Run `pytest` in `registry-copilot` first. It uses a fake provider and costs nothing.
6. Send each paper to `POST /extract` on the local stack with `provider` `default` and the agreed `maxCostUsd`. Run one paper, read it, then run the rest. Add up `costUsd` from the last `usage` event of each run. Count the whole `maxCostUsd` for a run that has none.
7. Stop when the total reaches the agreed amount, when two papers in a row fail, or when the provider asks for credit. Do not raise the limit yourself.
8. Keep results in `reports/`, which git ignores. Do not commit paper text or answers.

## What to report

For each field, over all papers:

| Measure | Meaning |
|---|---|
| Agrees, differs, adds, misses | Judged by a person against the checked entry. Say who judged |
| False answer | Copilot answered and the paper says nothing. The most harmful fault, so report it first |
| False blank | Copilot gave the standard blank text and the paper has the answer |
| Quote found | Share of answers with `quoteVerified` true |
| Quote supports | Share of found quotes that a person says support the answer |
| Faults | Blank or broken sections, by error code |
| Cost and time | For one paper: middle value and highest |

The checked entry can be wrong. When Copilot and the entry differ, read the paper before you call it a fault.

Compare two arms on the same papers in the same week. State the prompt version, model id, date and number of papers. With 10 papers, report counts and no percentages. Say what you did not measure.

A change to a prompt file or a setting needs a new version of each mode it changes, in `registry-copilot/copilot/prompts/<mode>/version.json` and `CHANGELOG.md`. Report the mode and version, such as `large@1.0.0`. Never edit the vendored IFCA files.
