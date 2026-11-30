---
name: run-local
description: Start, check or stop the local DOME Registry stack in Docker. Use for "run the registry", "start it locally", "is it working", or before testing any change by hand.
---

# Run locally

1. `scripts/init-local-secrets.sh`. It keeps existing files and prints no values.
2. `docker compose -f docker-compose-local.yml up -d --build`
   If Copilot stops with "operation not permitted", Docker is a snap. Add `-f docker-compose-snap.yml` after the first file.
3. Wait for `curl -s localhost:8180/api/health/ready` to say ready and name `dome_observatory_test_registry`. That is the real test copy on the lab server and needs the VPN.
4. First run only: `docker compose -f docker-compose-local.yml exec registry-ws npm run indexes -- --confirm`
5. Sign in at http://localhost:8180 with `admin`, `curator`, `author` or `giga`. Each password is the user name. Emails appear at http://localhost:8182.

Stop with `docker compose -f docker-compose-local.yml stop`. Do not remove volumes unless the maintainer asks.

Do not run `docker compose config` or `docker inspect`. They print secrets. If a port or subnet is taken, report it. Do not change a subnet without the lead, because a wrong range can hide other servers.
