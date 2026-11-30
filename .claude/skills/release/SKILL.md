---
name: release
description: Prepare a release of DOME Registry v3. Use for "make a release", "tag a version". Does not deploy.
---

# Release

1. `main` is clean and pushed, and CI is green for that commit. Check it on GitHub.
2. Run the full browser journey against the local stack.
3. Run the `security-check` skill on the changes since the last tag.
4. Regenerate `contracts/openapi.json` with `npm run openapi` in `registry-ws` and commit it.
5. Choose the version: major for a breaking change of the API or stored data, minor for new features, patch for fixes. Write what changed in plain sentences.
6. Ask the maintainer before you tag or publish. Then tag `vX.Y.Z` and push the tag.

Never tag a `checkpoint/*` branch.
