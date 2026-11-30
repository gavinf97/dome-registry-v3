# 0002 Permissions

Date: 2026-11-30. Status: accepted. The code is `registry-ws/src/permissions/permissions.ts`, and its test holds this same table.

| Action | Owner | Journal curator, own journals | Admin |
|---|---|---|---|
| Edit, submit, discard a draft | Own entries | Own entries | All |
| See unpublished work | Own entries | Their journals | All |
| Approve, reject, correct | No | Yes, except their own entries | Yes |
| Request changes, write notes | No | Yes | Yes |
| Hide or restore a version, withdraw an entry | May request withdrawal | Yes | Yes |
| Lock, transfer, change journal, assign | No | No | Yes |
| Manage journals, grants and accounts | No | No | Yes |
| Purge, with a tombstone | No | No | Yes |

- Admins come from server config. Curators come from signed grants, given to one account for one journal, with an optional end date.
- Shared logins are not offered, because the trail must say who acted. A journal office uses several delegated accounts and one alert mailbox.
- An API token can read and edit its owner's drafts. It cannot submit.
