---
name: prompts-sync
description: Change a Copilot prompt or setting and keep DOME Registry v3, DOME Copilot and the two live sites in step. Use for "change the prompt", "bump the prompt version", "are the prompts in step", "tag the prompts". Stops before any tag, push or deploy.
---

# Prompts in step

A Copilot prompt or setting lives in two repositories that must hold the same files:

| Repository | Folder |
|---|---|
| DOME Registry v3 (this one) | `registry-copilot/copilot/prompts` |
| DOME Copilot (`~/PhD_Code/dome-copilot-local`) | `src/dome_copilot/core/prompts` |

Each mode (`large`, `small`, `short-context`, `details`) has a `version.json` and a `CHANGELOG.md`. Each version has a tag `prompts-<mode>-<version>` in `gavinf97/dome-copilot-local`. The hosted Copilot and the Registry both report the version of a mode, so an out of step prompt shows up in a saved entry.

`scripts/prompts-check.sh` tells you where things stand, and it is the check after every step. A person can run it by hand.

## Steps

1. Run `scripts/prompts-check.sh` first. If it fails before you start, stop and say why.
2. Change the file in one repository only, on a branch. Read the section "To change a prompt or a setting" in `registry-copilot/copilot/prompts/README.md`.
3. Run the version tool and read the new hashes:
   - here: `python -m copilot.versions` in `registry-copilot`
   - in Copilot: `python -m dome_copilot.core.versions`
4. Choose the new version for each changed mode, MAJOR.MINOR.PATCH:
   - MAJOR when the form of the answers changes.
   - MINOR when a change of words or settings changes what the model does.
   - PATCH for a fix with no effect on the model, such as a typo in a comment.
   A change to a file in `shared/` changes every mode.
5. Write the version and the new hashes in each `version.json`, and add an entry at the top of each `CHANGELOG.md`, in plain sentences.
6. Copy the changed files, the `version.json` files and the changelogs to the other repository, so the two folders are identical. Do not copy `__pycache__`.
7. Run `scripts/prompts-check.sh`. Expect one FAIL for the tag of the new version, which is made in step 9. Every other line must be OK. Run the prompt tests in each repository through `scripts/heavy.sh`, one at a time.
8. Commit in both repositories, with a plain sentence that says what changed and the version, such as "Put each link on its own line, as prompt version large 1.1.0". Use the same sentence in both. **STOP.** Show the diff summary and ask before any push or pull request.
9. After both changes are merged to `main`, **STOP** and ask: "Shall I tag `prompts-<mode>-<version>` on dome-copilot-local and push the tag?" Tag only after an explicit yes in this conversation, on the commit that holds the new prompts. Never move or delete a tag that was pushed. A mistake gets a new version.
   ```
   git -C ~/PhD_Code/dome-copilot-local tag -a prompts-<mode>-<version> -m "Prompts <mode> <version>"
   git -C ~/PhD_Code/dome-copilot-local push origin prompts-<mode>-<version>
   ```
10. Run `scripts/prompts-check.sh --remote`. It must pass.
11. **STOP** and ask whether to deploy. After a yes, follow the `deploy` skill: both `./deploy.sh registry` and `./deploy.sh copilot`.
12. Run `scripts/prompts-check.sh --live`. It must pass. If the live version differs, say which site is behind and do not try other fixes.

## Measuring a change

A new prompt is a change of behaviour. Use the `copilot-eval` skill to compare it with entries that a person has checked, before a MINOR or MAJOR version goes online. It costs model calls, so ask first.

## What not to do

- Do not edit the vendored IFCA files in `registry-copilot/vendor`.
- Do not change one repository and leave the other for later. The tests in both fail until the hashes, the version and the changelog agree.
- Do not tag or push without a yes.
