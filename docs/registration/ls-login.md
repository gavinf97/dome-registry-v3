# Register with Life Science Login

Submit this in the Life Science Login service registration page. A new service usually starts in a test environment and moves to production after a review. The reviewers and the time it takes are not published.

## Steps

1. Register the service with the values below, for the test environment first. Replace `REGISTRY_HOST`.
2. Put the client id in `REGISTRY_LSLOGIN_CLIENT_ID`.
3. Put the client secret in the file `secrets/oidc_lslogin_secret` with mode 600.
4. Add `lslogin` to `REGISTRY_PROVIDERS` and restart the API, which does not start while the client id or the secret is missing.
5. Sign in with a test account.
6. Ask for production once the privacy notice is public.

## Form values

| Field | Value |
|---|---|
| Service name | DOME Registry |
| Service URL | `https://REGISTRY_HOST` |
| Protocol | OpenID Connect |
| Client type | Confidential, with a client secret |
| Flow | Authorization code |
| PKCE | S256 |
| Token endpoint login | `client_secret_post` |
| Redirect URI | `https://REGISTRY_HOST/api/auth/callback/lslogin` |
| Redirect URI for a test on your own computer | `http://localhost:8180/api/auth/callback/lslogin` |
| Scopes | `openid profile email` |
| Refresh tokens | Not needed |
| Privacy notice | `https://REGISTRY_HOST/PRIVACY_PAGE` |
| Organisation | `ORGANISATION_NAME`, `COUNTRY` |

### Description

> The DOME Registry is a public database of reports on supervised machine learning methods in biology, written against the DOME recommendations. Reading is open to everyone. Researchers sign in to write and edit reports, and journal curators sign in to review them. The service supports reproducible machine learning in the life sciences and is linked to the ELIXIR community that published the DOME recommendations.

### Why each scope is needed

| Scope | Use |
|---|---|
| `openid` | The subject identifies the account. It is the only value used to match a person to an account |
| `profile` | Fills in the name on first sign in. The person can change it |
| `email` | Suggests an address for alerts. Nothing is sent until the person confirms it in the Registry |

We do not ask for `eduperson_orcid`. A verified ORCID iD comes only from signing in with ORCID.

## Settings

| Setting | Value |
|---|---|
| Issuer | `https://login.aai.lifescience-ri.eu/oidc/` with the last slash |
| Admin entry | `https://login.aai.lifescience-ri.eu/oidc/\|SUBJECT` in `REGISTRY_ADMINS`. The last slash is part of the issuer |
| Logout | The Registry ends its own session. The Life Science Login session stays open |

## Privacy notice

- We store the subject identifier, the name, an email address if the person keeps it, and the sign in dates.
- The legal basis, the retention period and the data controller are `TO BE SET BY DATA_CONTROLLER_NAME`.
- Names appear on public pages when the person has turned on "Show my name". Email addresses are never public. Administrators can see them.
- A person can download their data or delete the account.
- Data is stored at `HOSTING_LOCATION`.
- Contact: `PRIVACY_CONTACT_EMAIL`.

## Contacts

| Role | Value |
|---|---|
| Administrative | `MAINTAINER_NAME`, `MAINTAINER_EMAIL` |
| Technical | `TECHNICAL_CONTACT_NAME`, `TECHNICAL_CONTACT_EMAIL` |
| Security | `SECURITY_CONTACT_EMAIL` |
| Support | `SUPPORT_CONTACT_EMAIL` |

## What was checked

| Point | State |
|---|---|
| Issuer with the last slash, endpoints, S256, the three scopes, `client_secret_post` | Verified in the public discovery document, 2026-11-30 |
| Our code can start a login from that document | Verified, 2026-11-30 |
| The registration form and its field names | Unverified. Field names above are our best match |
| Who approves, how long it takes, which documents they ask for | Unverified |
| The issuer used for the test environment | The same as above, verified 2026-12-01 |
| Whether the subject stays the same if the client is registered again | Unverified. Discovery lists public subjects only, which suggests it does |
| Whether a localhost redirect URI is accepted | Accepted for a test service, 2026-12-01 |
| A login with real credentials | Verified in the test environment, 2026-12-01 |
