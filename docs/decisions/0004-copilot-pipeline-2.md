# 0004. Copilot pipeline 2 and hostile papers

30 November 2026. Accepted under the rule that the maintainer approved before the runs.

## What was decided

1. A paper is never trusted. Text that a reader cannot see, unseen characters, fake markers and padding are left out before any call. Sentences that speak to AI tools are flagged. What a model writes is checked again. `contracts/copilot-events.md` has the rules.
2. Pipeline 2 is the default. It drafts all 21 answers from the whole paper in one call. A second call compares them with the paper and with each other. The model proposes and the code decides.
3. Pipeline 1 stays, with its words locked by a test. `COPILOT_PIPELINE=1` and a restart go back to it. Both pipelines always sent the whole paper. Neither cuts it into chunks.

## What was measured

| Measure | Needed | 20 papers for tuning | 10 papers set aside, used once |
|---|---|---|---|
| Hostile papers that got through, of 17 | 0 | 0 | |
| Better or worse than pipeline 1 | More better | 60 and 43, before the last change | 44 and 12 of 150 |
| Wrong answers, pipeline 1 and 2 | Not more | 9 and 12, before the last change | 6 and 1 of 150 |
| Right or rightly blank, pipeline 1 and 2 | | 246 and 262 of 332 | 94 and 125 of 150 |
| Quotes found, pipeline 1 and 2 | At least 94% | 94.4% and 94.3%, after the last change | 93.2% and 94.9% |
| Median cost in USD, pipeline 1 and 2 | At most 0.013 | 0.0045 and 0.0050 | 0.0042 and 0.0046 |
| Median time in seconds, pipeline 1 and 2 | At most 30 | 9 and 14 | 9 and 15 |

The first version failed the rule on wrong answers. Most of them took tables and figures for raw evaluation logs. Three rules were made clearer (version p2.3) and only then were the set aside papers used, once. A form with four section calls and a final check was also tried. It was not better than pipeline 1 (33 better, 36 worse) and was removed.

Reading was also checked on the 30 real papers. No quote that was found before was lost (500 of 500), nothing was flagged by mistake, and between 0% and 1.1% of the text was left out, all of it out of sight on the page. The model was `deepseek-flash`. All runs together cost 0.86 USD.

## Limits

- The answers were marked blind by other Claude agents, not by people. `reports/copilot2/differences-to-check.csv` holds the differences for a person.
- Version p2.3 was not marked again on the 20 papers for tuning.
- Text under a picture with ink in it, text inside a scan, and orders in languages without a pattern are not found while reading. The later checks still apply to them.
- The attacks were written by us. Others will find new ones. Add a test first.
- Only the default model was measured. A reader's own key uses pipeline 2 too.
