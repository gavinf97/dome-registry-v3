# Contributing

Thank you for helping with DOME Registry. Read [AGENTS.md](AGENTS.md) first. It holds the safety rules, the security model and the checks to run, for people and for coding agents, and it wins where this page is shorter.

## Report a problem

Open an [issue](https://github.com/gavinf97/dome-registry-v3/issues/new/choose) and pick the form that fits. Say what you did, what you saw and what you expected. Give the short id or link of the entry if there is one. Never paste a password, a token, a key or another person's data.

Report a security problem privately, as [SECURITY.md](SECURITY.md) says.

## Set up

You need Docker, Node.js 24 and about 4 GB of free memory. The README shows how to start the site on your computer. Use `docker-compose-throwaway.yml` for anything that makes invented entries, never the test copy of the real data.

## Run the checks

```bash
npm run check                                    # copy, private data and schema checks
cd registry-ws && npm ci && npm run lint && npm test
docker compose -f docker-compose-test.yml up -d --wait && npm run test:db
cd ../registry-ui && npm ci && npm run lint && npm test
```

Each folder has its own AGENTS.md with the rules for that service. Tests use invented people and `example.org` addresses.

## Make a change

1. Open an issue first for anything larger than a small fix, so the approach can be agreed.
2. Work on a branch and keep each commit to one working step.
3. Write commit messages as plain sentences in the imperative.
4. Follow [docs/writing/STYLE.md](docs/writing/STYLE.md) for every word a person reads, and [docs/design/DESIGN.md](docs/design/DESIGN.md) for anything on a page.
5. Say in the pull request what you tested and what you did not.

## Files that are not ours

Do not edit `schema/vendor`, which comes from [DOME schema](https://github.com/BioComputingUP/dome-schema), or `registry-copilot/vendor`, which comes from [dome-copilot](https://github.com/IFCA-Advanced-Computing/dome-copilot). A change to a prompt goes in the wrapper in `registry-copilot/copilot`.

Part of `registry-copilot` is shared with [DOME Copilot Local](https://github.com/gavinf97/dome-copilot-local). Say so in the pull request when you change it, so the fix can be carried across.

## Licence

By contributing you agree that your code is released under the [MIT licence](LICENSE) and your data and documentation under CC BY 4.0, as [LICENSE-DATA.md](LICENSE-DATA.md) says.
