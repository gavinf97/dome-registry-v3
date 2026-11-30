---
name: security-check
description: Check a DOME Registry change for security faults before it is merged. Use for "security check", "is this safe", and after any change to login, permissions, uploads, Copilot, database access or Docker.
---

# Security check

For each changed route: who may call it, which `can()` action decides, what a stranger and a curator of another journal get (404), which DTO bounds the body, and which test proves it.

For each changed query: can user text reach an operator or `$regex`, is there a limit and a time limit, are fields projected.

For each log line and error: could it hold a key, cookie, email, paper text or a provider message.

Then run `npm run check`, the API tests, and `docker run -v "$PWD:/repo" zricethezav/gitleaks:v8.30.0 git /repo --redact --no-banner`.

Report by severity, with the file and line. Say what you did not check.
