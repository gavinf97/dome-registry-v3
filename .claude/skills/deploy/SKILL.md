---
name: deploy
description: Deploy DOME Registry v3 to a server. Use only when the maintainer says deploy in the current conversation. There is no server yet.
---

# Deploy

There is no test or production server yet, and no production compose file. Stop and say so.

When a server exists, this skill will need: its address outside git, secret files on the server with mode 600, a named environment file that is never a developer's `.env`, images pinned by digest, a backup that was restored once as a test, and a way back to the previous images.

CI never deploys. The live Registry is another project and is never touched.
