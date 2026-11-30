# DOME Registry v3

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

## Licence

The software is under the [MIT licence](LICENSE). Registry data and documentation are CC BY 4.0. Prompts in `registry-copilot/vendor` come from [dome-copilot](https://github.com/IFCA-Advanced-Computing/dome-copilot) under Apache-2.0.
