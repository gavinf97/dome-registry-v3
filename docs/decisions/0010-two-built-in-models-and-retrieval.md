# 0010. Two built-in models, and passages for the AI4EOSC model

17 December 2026. Accepted by the maintainer.

## What was decided

1. The built-in Copilot has two models, shown as two equal choices with neither picked first.
   - DeepSeek, on the maintainer's key, reads the whole paper in one call with pipeline 2, as in decision 0004.
   - AI4EOSC, on the maintainer's AI4EOSC key, runs on the hardware of IFCA-CSIC in Santander, Spain. It uses a Qwen embedding model and a Mistral chat model on `vllm.cloud.ai4eosc.eu`, with pipeline 3.
2. Each person has 5 runs a day of each model, counted apart. The daily spending cap counts only DeepSeek, because AI4EOSC has no price per token.
3. Pipeline 3 cuts the paper into passages. This changes point 3 of decision 0004 for the AI4EOSC model only. Pipelines 1 and 2 still send the whole paper.
4. A person with no key on the DOME Copilot website is sent to sign in to the Registry and use these two models.

## Pipeline 3

It starts from the method of the DOME Copilot paper and the IFCA code at `e157c7b`:
- the endpoint `https://vllm.cloud.ai4eosc.eu`;
- the models `Qwen/Qwen3-Embedding-4B` and `mistralai/Mistral-Small-3.1-24B-Instruct-2503`;
- passages of about 1,000 tokens with 200 in common;
- the 5 closest passages for each field, and one call for each field.

What we changed, and why:

| Change | Why |
|---|---|
| The 10 closest passages for each field, found by meaning and by exact words together | Five often missed the passage with the answer. Exact words find names of datasets and measures that meaning alone ranks low |
| A card of the paper's own task, model, data and evaluation, and of the models it only uses or cites, written first and given to every field | In the paper's AlphaFold case, passages about a tool the paper only used drew answers to that tool. Each field saw only its own passages and could not tell |
| A last call that reads all 21 answers together with the card | It catches what one field alone cannot see: an answer about another model, the same text in several fields, a claim with no quote. It replaces the IFCA post-processing step. As in pipeline 2, the model only proposes, and the code keeps a change only when its quote is in the paper or when it empties an answer |
| The checks of v3 stay: hostile papers, quotes found in the text, publication details looked up, links not in the paper removed | They were measured in decision 0004 |

The model ids and the context length are set from what `vllm.cloud.ai4eosc.eu/v1/models` lists, and can be changed in the settings without a release.

## Still to measure

Before the AI4EOSC model is switched on for everyone, the copilot-eval skill compares the following on 10 checked papers, including the AlphaFold case of the paper:
- the IFCA method as it was;
- 10 passages;
- 10 passages with the card;
- 10 passages with the card and the last call;
- DeepSeek with pipeline 2.

False answers count first.
