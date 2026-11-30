# Schema

`vendor/v1.0.0` is an exact copy of DOME schema v1.0.0. `dome-schema.lock.json` records the source commit and a SHA-256 for each file. This is the only copy in the project, and every service validates against it.

- `npm run check:schema` confirms the copy matches the lock.
- `node scripts/schema-sync.mjs remote` compares with GitHub.
- `node scripts/schema-sync.mjs update --commit <sha>` shows what would change. Add `--write` to apply.

Schema v2 is out of scope here. Its replacement is being designed separately.
