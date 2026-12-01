# Secrets folder

Files here hold one secret each and are ignored by git. Create them with `scripts/init-local-secrets.sh`, which generates random local values with mode 600.

| File | Used by | How it gets its value |
|---|---|---|
| `session_key` | registry-ws | Generated |
| `signing_key` | registry-ws | Generated |
| `copilot_shared_key` | registry-ws, registry-copilot | Generated |
| `relay_key` | registry-ws, model-relay | Generated. Signs which address a Copilot run may call. Copilot must never hold it |
| `oidc_keycloak_secret` | registry-ws, local Keycloak | Generated |
| `oidc_orcid_secret` | registry-ws | Copied by a maintainer from the ORCID developer page |
| `oidc_lslogin_secret` | registry-ws | Copied by a maintainer from the Life Science Login service page |
| `oidc_eosc_secret` | registry-ws | Copied by a maintainer from the EOSC registration |
| `zenodo_token` | tools/archive | Copied by a maintainer. Can write every Zenodo record of its account, so the tool refuses any record but the Registry's |
| `deepseek_api_key` | registry-copilot | Copied by a maintainer |

Run the script again after an update, because Docker does not start a service while one of its files is missing. It keeps the files that exist.

To let people use a model at any address, see `docs/registration/own-models.md`.

Never paste a secret into an issue, a commit, a chat or a log.
