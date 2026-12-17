# 0002 Permissions

Date: 2026-11-30. Status: accepted. The code is `registry-ws/src/permissions/permissions.ts`, and its test holds this same table.

| Action | Owner | Journal curator, own journals | Admin |
|---|---|---|---|
| Edit, submit, discard a draft | Own entries | Own entries | All |
| See unpublished work | Own entries | Their journals, from the first time it is sent | All |
| Approve, reject, correct | No | Yes, except their own entries | Yes |
| Return to draft with a message, write notes | No | Yes | Yes |
| Hide or restore a version | No | Yes | Yes |
| Flag a released entry | May ask | Yes, except their own entries | Yes |
| Remove or restore an entry | May ask | No | Yes |
| Lock, transfer, change journal, assign | No | No | Yes |
| Manage journals, grants and accounts | No | No | Yes |
| Decide on a request to take over an entry | No | No | Yes |
| Purge, with a tombstone | No | No | Yes |

- A draft that was never published or sent for review is discarded after 365 days without a change (`registry-ws/src/entries/draft-expiry.ts`). The history records it as done by the system.
- A draft that was never sent is seen by its author and admins only. Once sent, its curators keep seeing it, also when it goes back to draft. Approved as a first rule on 30 November 2026, to be reviewed.
- Anyone may draft with Copilot on entries they may edit, curators included. Answers are kept on the server for a year, so a closed page wastes nothing.
- Admins come from server config. Curators come from signed grants, given to one account for one journal, with an optional end date.
- Shared logins are not offered, because the trail must say who acted. A journal office uses several delegated accounts and one alert mailbox.
- An API token can read and edit its owner's drafts. It cannot submit.
