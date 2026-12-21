---
name: deploy
description: Redeploy DOME Registry v3 and the hosted DOME Copilot to the OVHcloud preview server. Use only when the maintainer says deploy in the current conversation. Covers the checks before, the right deploy command for each case, the checks after and the way back.
---

# Deploy

This puts `main` of DOME Registry v3 and of DOME Copilot online on the OVHcloud preview server. The deploy repository `~/PhD_Code/dome-ovh-deploy` holds the script, and its `README.md` holds the server details, so read that and do not copy them here.

Deploy only when the maintainer says deploy in the current conversation. CI never deploys. The v1 Registry is another project and is never touched. If a step fails, stop and report. Do not guess at a fix on the server.

## 1. Before

Everything below must be true. Each check is a command, so a person can run it as well.

1. Both repositories are on `main`, clean and pushed. `deploy.sh` ships the local `main`, so a branch or an unpushed commit is not what goes online.
   ```
   git -C ~/PhD_Code/dome-registry-v3 status --short
   git -C ~/PhD_Code/dome-registry-v3 fetch -q && git -C ~/PhD_Code/dome-registry-v3 log --oneline origin/main..main
   ```
   Both commands print nothing when all is well. Do the same for `dome-copilot-local` when Copilot is part of this deploy.
2. CI is green on that commit: `gh run list --branch main --limit 3` in each repository.
3. When Copilot or a prompt changed, run `scripts/prompts-check.sh --remote` and fix every FAIL first. Use the `prompts-sync` skill for that.
4. Run `scripts/live-check.sh` once to know how the sites look before you change them.

## 2. Choose the command

Run it from `~/PhD_Code/dome-ovh-deploy`.

| What changed | Command |
|---|---|
| Registry only (site, API or the Copilot inside the Registry) | `./deploy.sh registry` |
| Hosted Copilot only | `./deploy.sh copilot` |
| Copilot, and the last change of a round, so the website and the programs to download are the same version | `./deploy.sh copilot-all` (about 8 minutes) |
| Only the files of the deploy repository, such as the Caddyfile or the compose file | `./deploy.sh config` |
| A prompt or a setting of a Copilot mode | `./deploy.sh registry` and `./deploy.sh copilot`, so both sites report the same version |

Every Copilot deploy restarts the hosted Copilot and ends every open session, because keys are kept in memory only. Do not deploy it while someone is using it. Use `copilot` for the steps of a round and `copilot-all` once, after the last change.

Images are built on the server from the commit, and the old version comes back by itself when the new one is not healthy within three minutes. A rollback never changes the database.

## 3. After

1. `scripts/live-check.sh` must end with `0 FAIL`. Follow the `live-check` skill for any WARN or FAIL.
2. `scripts/prompts-check.sh --live` must pass, so the live sites report the versions in the repositories.
3. Open both sites once and look at the page you changed.
4. Tell the maintainer what went online, with the commit ids, and the result of both checks.

## 4. Way back

```
./deploy.sh rollback registry
./deploy.sh rollback copilot
```

Roll back only the app that failed, then run the checks again and say so. A rollback goes to the version before the last deploy, not further.

## Before a real launch

The preview asks search engines to stay away. That block is in the `SEARCH VISIBILITY` part of the Caddyfile on this server only, and neither app knows about it. A launch on another server starts visible unless that block is copied. The deploy `README.md` says how to turn it off here. Check any new site with `curl -sI https://HOST | grep -i x-robots`.

Names and sign-in callbacks change together: `./deploy.sh names` is in the deploy `README.md`, and each login service needs the new callback address.
