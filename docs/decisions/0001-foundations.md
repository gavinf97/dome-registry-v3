# 0001 Foundations

Date: 2026-11-30. Status: accepted.

| Decision | Reason | Checked by |
|---|---|---|
| Schema v1.0.0, pinned to `e32303ae4550` | The project is settling its next schema elsewhere. Upstream has no v1 tag | `scripts/schema-sync.mjs remote` passed |
| Mongoose 8, driver 6, MongoDB 4.2 in tests | The lab server is 4.2 | Connected to 4.2.24 with 8.24.11 |
| No transactions. Revision first, then compare and set | Standalone server | Three concurrent updates gave one winner |
| `openid-client` 6 | Maintained, certified, supports PKCE and nonce | Loads in Node 24. Jest needs `--experimental-vm-modules` |
| pypdfium2 for PDF text | Permissive licence. PyMuPDF is AGPL | Read a 12 page paper page by page |
| Copilot prompts from IFCA `dome-copilot` at `e157c7b56b2e` | Apache-2.0. Its 21 question keys equal the schema's 21 fields | Compared key by key |
| Identifier lookup sits in `registry-ws` | The server must set the journal, because the journal decides who can review | Europe PMC returns NLM id and ISSN |
| Journals keyed by NLM id | Names vary. The Observatory list has three spellings of PLOS ONE | Public API, 2026-11-30 |

## Score

The score counts the 21 named fields. A value is trimmed and compared without case. Empty values and "not available" style values count as missing. "No" counts as an answer, as the v1 schema guidance says. The rule has a version, and each stored score records it. Scores from the old Registry are kept beside the new one.

## Later decisions

- 30 November 2026: software under MIT, data and documentation under CC BY 4.0.
- 30 November 2026: the test copy on the lab server is named `dome_observatory_test_registry`.
- 30 November 2026: the trail stays in MongoDB. Deleting its newest events with direct database access can go unnoticed after a restart. Accepted for now.

## Open

- Signed-off score differences after migration
- Wizard (DSW) submission and APICURON before any move to production
- EOSC AAI registration
