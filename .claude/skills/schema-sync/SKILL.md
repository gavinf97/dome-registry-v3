---
name: schema-sync
description: Check, compare or update the pinned copy of DOME schema v1.0.0. Use for "check the schema", "has the schema changed", "sync the schema", or when the schema check fails in CI. Not for designing a new schema.
---

# Schema sync

The pinned copy in `schema/vendor` is the only schema in the project. The lock file records its commit and hashes.

1. `npm run check:schema`. If it fails, someone edited the copy. Restore it from git. Do not update the lock to match.
2. `node scripts/schema-sync.mjs remote`. "differs at main" means upstream changed the released v1 files. Show the maintainer the difference on GitHub.
3. To move to a new commit: `node scripts/schema-sync.mjs update --commit <40 character sha>`. Read the list. Add `--write` only after the maintainer agrees.
4. Run the API tests. `src/scoring/score.spec.ts` fails if the 21 fields no longer match.
5. A patch or minor change needs a note in `docs/decisions`. A major version is a new project decision. Stop and ask.

Never push to dome-schema from here.
