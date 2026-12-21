# 0011. Copilot fixes from the study of December 2026

21 December 2026. Accepted by the maintainer.

A study of both built-in models on published entries (kept outside git, in `reports/copilot3`) found faults with clear fixes. They apply to all three ways of drafting, in DOME Registry and in the standalone DOME Copilot alike. The same work gave the ways of drafting names and versioned their prompts (points 7 and 8).

## What was decided

1. **Answers are Markdown lists.** Each item of a field is a bullet with a bold label, and the entries of an item, such as each data set or model, go on nested bullets named after the entry. The model gives the value as a JSON list of lines, which the service joins. The Format text of the questionnaire, with its brackets and `|` signs, is never copied. "Not enough information is available" goes on the empty items alone, and on the whole field only when every item is empty. This replaces the plain "Label: content" rule. These were prompt versions w3, p2.5 and r3.6, now version 1.0.0 of each mode.
2. **No final check in the short context mode.** On the AI4EOSC model it emptied right answers and added notes that said nothing. Its words stay in `prompts/short-context/final-check.jinja` for later. The large model mode keeps its final check, which works on a large model.
3. **A blank reply means a busy provider.** Copilot waits 30, 45 and 60 seconds and asks again. One field or one section that still fails never ends the run, and the short context mode stops asking only after three fields in a row get no answer, or when the run nears its time limit, so the drafts made so far are always sent.
4. **One AI4EOSC run at a time for each site.** One more waits in line and is told so every 15 seconds. A third is asked to try again later.
5. **Better passages in the short context mode.** Each field reads the closest passages that fit, best first and at most eight, with a short list of the usual words of the field added to the word search. The name of the paper's own model is added only to the questions about the model.
6. **The stricter machine learning check is for large models only.** It turns away reviews, editorials and papers that only mention machine learning. On DeepSeek it lost no real paper; on the AI4EOSC model it lost 1 in 24, so the small model and short context modes keep the usual check. A blank reply to the check is never read as "no".

7. **The ways of drafting are named for the model they suit.** Large model (`large`, was pipeline 2), Small model (`small`, was pipeline 1) and Short context (`short-context`, was pipeline 3). The ids are used in the API, the settings and the pages, and the old numbers are still accepted everywhere. The paper details keep the words of the small model mode under their own name, `details`.
8. **Prompts and settings are files with a version for each mode.** Every word and setting that a mode sends is in `registry-copilot/copilot/prompts/`, with the same files in DOME Copilot Local. Each mode has a semantic version, a changelog and two hashes, one of its files and one of the prompts built from them, and a test fails when a hash changes without a new version. A run records its mode and version, such as `large@1.0.0`, and each version is tagged in the public DOME Copilot repository as `prompts-<mode>-<version>`, so a draft can always be traced to the words that made it. Both apps explain each mode step by step on an About page that links to its files at that tag.

## Not done

- The use-case rule and seven passages for data and evaluation: no gain in the study.
- A shared line across both sites that use the same AI4EOSC key: each site counts its own runs.
