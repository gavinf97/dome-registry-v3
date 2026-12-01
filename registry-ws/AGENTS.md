# registry-ws

Read the root `AGENTS.md` first.

- NestJS 11, Mongoose pinned to 8.24, Node 24. `npm ci`, never `npm install`, unless you are the lead adding a package.
- Types used in decorated constructor signatures need `import type`.
- Models live in `src/models` and are registered once in `src/database/database.module.ts`. Inject by name constant.
- Each feature folder holds its own module, controller, service, DTOs and specs. The lead adds it to `app.module.ts`.
- Every DTO property has a validator and `@ApiProperty`. Set a maximum length on every string.
- Every query has `.maxTimeMS()`. Every list has a limit. Project the fields you return. Never return a raw document.
- Use `can()` from `src/permissions` for every decision. An entry the caller may not see gives 404.
- Use `computeScore()` for every score.
- Public lists and figures are read from `PublicIndex`, held in memory. `EntryStore` tells it about each change. A new write to entries or revisions goes through `EntryStore`, or calls `changed()` itself.
- Write an audit event for every change, through the audit service.
- `openid-client` is ESM only. Load it with `await import()`. Jest needs the flags in `package.json`.
- Unit tests: `*.spec.ts`. Tests with a database: `*.db-spec.ts`, run by `npm run test:db` against `docker-compose-test.yml` on port 27142. Use a unique collection prefix or clean up your own documents. The database must be `dome_registry_v3_dev`.
- Finish with `npm run lint && npm test && npm run test:db && npm run build`.
