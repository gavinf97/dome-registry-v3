# 0008. Score rule 2

1 December 2026. Asked for by the maintainer, and kept until a newer schema asks in a way that needs no such rule.

Rule 1 counted a field as empty only when its whole text was a phrase such as "Not enough information is available". Tools write that phrase behind labels, such as "Parameter Count (p): Not enough information is available", and those counted as reported. Of 24,108 answers, 11,098 held the phrase and 1,080 of 1,148 entries had the full score.

Rule 2 reads a field in parts, and takes off labels and Markdown.

- A part is empty when it is one of the known words for nothing, starts with "Not enough information", "No information" or "No details", or is a sentence saying that the paper does not say.
- A field is reported when any part says something. One real figure or address is enough.
- "No" alone is an answer, as schema v1 says. "No" beside parts that are all empty is not, because it is how tools fill a form. For the meta predictor field it stays an answer.
- `GET /entries/:id` lists the fields that do not count in `unreported`, so no page needs a rule of its own.

On the 1,148 entries: the mean is 15.5 for AI assisted entries and 19.4 for entries by people, and it was 20.8 for all. The longer answers by people that no longer count, and a sample of the AI ones, were read. The kinds that were wrong were put right and are tests.

Each score holds the version of its rule. A stored score of an older rule is counted again when it is read, so nothing in the database had to change. Until the list in memory is loaded, a few seconds after a start, sorting by score still uses the stored numbers. The scores frozen from the first Registry stay as they were in its old routes.
