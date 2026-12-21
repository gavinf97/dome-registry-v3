# DOME Registry v3

[![CI](https://github.com/gavinf97/dome-registry-v3/actions/workflows/ci.yml/badge.svg)](https://github.com/gavinf97/dome-registry-v3/actions/workflows/ci.yml)
[![Code: MIT](https://img.shields.io/badge/code-MIT-blue.svg)](LICENSE)
[![Data: CC BY 4.0](https://img.shields.io/badge/data-CC%20BY%204.0-lightgrey.svg)](LICENSE-DATA.md)
[![Preprint](https://img.shields.io/badge/preprint-10.64898%2F2026.04.16.718888-orange.svg)](https://doi.org/10.64898/2026.04.16.718888)
![Status: under development](https://img.shields.io/badge/status-under%20development-yellow.svg)

The DOME Registry is a public database of reports on machine learning methods in biology. Each report answers 21 questions about the data, optimisation, model and evaluation behind a published method.

This repository is the third version, under development. The live Registry is at [registry.dome-ml.org](https://registry.dome-ml.org) and is a separate project.

## Run it on your computer

You need Docker and about 4 GB of memory.

```bash
git clone git@github.com:gavinf97/dome-registry-v3.git
cd dome-registry-v3
scripts/init-local-secrets.sh
docker compose -f docker-compose-local.yml up --build
```

| Address | What is there |
|---|---|
| http://localhost:8180 | The site |
| http://localhost:8180/api/docs | API reference |
| http://localhost:8181 | Test login with invented people |
| http://localhost:8182 | Emails the site has sent, caught locally |

The database is the test copy on the lab server, so you need the VPN and an `.env` file made from `.env.example`. To run without it, add `-f docker-compose-throwaway.yml`, which starts an empty local database.

## What is in here

| Folder | Purpose |
|---|---|
| `registry-ui` | The website (Angular) |
| `registry-ws` | The API (NestJS) and the only service that uses the database |
| `registry-copilot` | Drafts answers from a paper (Python) |
| `schema` | A pinned copy of [DOME schema](https://github.com/BioComputingUP/dome-schema) v1.0.0 |
| `contracts` | The agreed interface between the services |
| `tools` | Database copy and migration, run by maintainers |
| `docs` | Decisions, design standard and writing style |

## Work on it

Start with [AGENTS.md](AGENTS.md). It holds the safety rules, the security model and the checks to run. It applies to people and to coding agents.

```bash
npm run check                                    # copy, private data and schema checks
docker compose -f docker-compose-test.yml up -d --wait
cd registry-ws && npm ci && npm test && npm run test:db
```

## Deploy and keep in step

The preview runs on an OVHcloud server, deployed from `../dome-ovh-deploy`. Two read only scripts check that all is in step, and anyone can run them:

```bash
scripts/prompts-check.sh --remote   # Copilot prompts, versions and tags match in both repositories
scripts/live-check.sh               # the live sites answer, with the right headers and no foreign CORS
```

Run them after every deploy, with `scripts/prompts-check.sh --live` to compare the live versions. The skills in `.claude/skills` (`deploy`, `prompts-sync`, `live-check`) say how, and [AGENTS.md](AGENTS.md) lists them all.

## Contributing and support

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Ask for help as [SUPPORT.md](SUPPORT.md) says, and report security problems privately, as [SECURITY.md](SECURITY.md) says. [CHANGELOG.md](CHANGELOG.md) lists what changed.

## Cite

Cite the [DOME Copilot preprint](https://doi.org/10.64898/2026.04.16.718888), the [DOME Registry paper](https://doi.org/10.1093/gigascience/giae094) and the [DOME recommendations](https://doi.org/10.1038/s41592-021-01205-4). [CITATION.cff](CITATION.cff) has the details, and GitHub shows them under "Cite this repository".

## Licence

The software is under the [MIT licence](LICENSE). Registry data and documentation are under CC BY 4.0, as [LICENSE-DATA.md](LICENSE-DATA.md) says. Prompts in `registry-copilot/vendor` come from [dome-copilot](https://github.com/IFCA-Advanced-Computing/dome-copilot) under Apache-2.0. [NOTICE](NOTICE) lists every file that is not ours, with its source and licence.
