#!/usr/bin/env bash
# Creates random local secrets. Never overwrites an existing file and never prints a value.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../secrets"
for name in session_key signing_key copilot_shared_key relay_key oidc_keycloak_secret; do
  if [ -s "$name" ]; then echo "kept    $name"; else openssl rand -hex 32 | tr -d '\n' > "$name"; echo "created $name"; fi
done
# Provider secrets are supplied by a maintainer. An empty file means the provider is off.
for name in oidc_orcid_secret oidc_lslogin_secret oidc_eosc_secret deepseek_api_key smtp_password; do
  if [ -e "$name" ]; then echo "kept    $name"; else : > "$name"; echo "empty   $name"; fi
done
