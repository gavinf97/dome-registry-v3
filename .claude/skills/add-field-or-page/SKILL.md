---
name: add-field-or-page
description: Add or change an API field, a detail or a page in DOME Registry. Use for "add a field", "add a page", "show X on the entry page". Not for changing the 21 questions, which belong to DOME schema.
---

# Add a field or a page

1. Decide where it belongs. The 21 answers are fixed by `schema/vendor`. A structured extra is a detail in `schema/details`. Anything else is a field of the entry.
2. Change `contracts/api-outline.md` first.
3. A detail: add it to a new version folder in `schema/details`, then point `CURRENT` at it. Never edit a released version.
4. API: DTO with validators and limits, projection, `can()` for every decision, an audit event for every change, tests for owner, curator, other curator, admin and anonymous.
5. Page: a lazy route, one `h1`, loading, empty and error states, tokens only. Update the mock data.
6. Text: use the `write-copy` skill. Look at it: use the `ui-review` skill.
7. Run every check in `AGENTS.md`, then try it in the running stack.
