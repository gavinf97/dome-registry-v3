# Optional details

Structured details beside the 21 answers of DOME schema v1.0.0. `CURRENT` names the version in use.

`details.json` is the one definition. The API validates against it, Copilot drafts from it and the website builds its form from it. `v2` names the field in the `dome-registry-v2` schema that each detail came from.

Adding a detail is a minor version. Renaming, removing or retyping one is a major version. A released version is never edited.

Details never change the score or the v1.0.0 export. See [decision 0003](../../docs/decisions/0003-hybrid-details.md).
