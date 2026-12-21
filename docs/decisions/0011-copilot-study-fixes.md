# 0011. Copilot fixes from the study of December 2026

21 December 2026. Accepted by the maintainer.

A study of both built-in models on published entries (kept outside git, in `reports/copilot3`) found faults with clear fixes. They apply to all three pipelines, in DOME Registry and in the standalone DOME Copilot alike.

## What was decided

1. **Answers are Markdown lists.** Each item of a field is a bullet with a bold label, and the entries of an item, such as each data set or model, go on nested bullets named after the entry. The model gives the value as a JSON list of lines, which the service joins. The Format text of the questionnaire, with its brackets and `|` signs, is never copied. "Not enough information is available" goes on the empty items alone, and on the whole field only when every item is empty. This replaces the plain "Label: content" rule. Prompt versions w3, p2.5 and r3.6.
2. **No final check in pipeline 3.** On the AI4EOSC model it emptied right answers and added notes that said nothing. Its prompt stays in `prompts3.py` for later. Pipeline 2 keeps its final check, which works on a large model.
3. **A blank reply means a busy provider.** Copilot waits 30, 45 and 60 seconds and asks again. One field or one section that still fails never ends the run, and pipeline 3 stops asking only after three fields in a row get no answer, or when the run nears its time limit, so the drafts made so far are always sent.
4. **One AI4EOSC run at a time for each site.** One more waits in line and is told so every 15 seconds. A third is asked to try again later.
5. **Better passages in pipeline 3.** Each field reads the closest passages that fit, best first and at most eight, with a short list of the usual words of the field added to the word search. The name of the paper's own model is added only to the questions about the model.
6. **The stricter machine learning check is for large models only.** It turns away reviews, editorials and papers that only mention machine learning. On DeepSeek it lost no real paper; on the AI4EOSC model it lost 1 in 24, so pipelines 1 and 3 keep the usual check. A blank reply to the check is never read as "no".

## Not done

- The use-case rule and seven passages for data and evaluation: no gain in the study.
- A shared line across both sites that use the same AI4EOSC key: each site counts its own runs.
