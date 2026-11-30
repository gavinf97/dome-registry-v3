# Register with ORCID

Send this from the ORCID account of the person who will look after the client. ORCID public API credentials are self-service, so no one has to approve the request.

## Steps

1. Sign in to ORCID and open Developer tools in the account menu.
2. Copy the values below into the form. Replace `REGISTRY_HOST` with the real host name.
3. Put the client id in `REGISTRY_ORCID_CLIENT_ID`.
4. Put the client secret in the file `secrets/oidc_orcid_secret` with mode 600. Do not paste it anywhere else.
5. Add `orcid` to `REGISTRY_PROVIDERS` and restart the API.
6. Sign in once and check that your ORCID iD appears on the account page.

## Form values

| Field | Value |
|---|---|
| Application name | DOME Registry |
| Application URL | `https://REGISTRY_HOST` |
| Redirect URI | `https://REGISTRY_HOST/api/auth/callback/orcid` |
| Scope used | `openid` |

### Description

> The DOME Registry is a public database of reports on supervised machine learning methods in biology. Authors describe how they handled data, optimisation, model and evaluation, following the DOME recommendations. We use ORCID to sign people in and to show who wrote a report when they agree to it. People who contributed to the earlier Registry use their ORCID iD to confirm which entries are theirs. We ask for the `openid` scope and do not write to ORCID records.

## Local and test use

ORCID expects https redirect URIs on real hosts. For tests, use the ORCID sandbox with its own client and set `REGISTRY_ORCID_ISSUER` to `https://sandbox.orcid.org`.

A public server that uses the sandbox signs people in without giving them a verified ORCID iD. This stops a sandbox iD being used to claim real entries.

## Settings

| Setting | Value |
|---|---|
| Issuer | `https://orcid.org` |
| Subject | The ORCID iD, such as `0000-0002-1825-0097` |
| Token endpoint login | `client_secret_post`, the only method ORCID lists |
| PKCE | Off. ORCID does not list it |
| Email | Not provided |
| Admin entry | `https://orcid.org\|0000-0000-0000-0000` in `REGISTRY_ADMINS`, with the person's own iD |

## Privacy notice

The notice must be public before the first real user signs in. It needs these points:

- We store the ORCID iD, the name that the person made public on ORCID, the date of first sign in and the date of the last one.
- We use them to sign the person in and to record who changed an entry.
- A name and ORCID iD appear on public pages when the person has turned on "Show my name".
- A person can download their data or delete the account. Entries stay, under "Former contributor".
- Who is responsible for the data: `DATA_CONTROLLER_NAME`. Contact: `PRIVACY_CONTACT_EMAIL`.

## Contacts

| Role | Value |
|---|---|
| Maintainer | `MAINTAINER_NAME`, `MAINTAINER_EMAIL` |
| Security | `SECURITY_CONTACT_EMAIL` |

## What was checked

| Point | State |
|---|---|
| Issuer, endpoints, `openid` scope, RS256, `client_secret_post`, no PKCE | Verified in the public discovery document, 2026-11-30 |
| Our code can start a login from that document | Verified, 2026-11-30 |
| Form names and https rule | Unverified. Check them on the page |
| A login with real credentials | Unverified until the client exists |
| Whether a membership is needed | Unverified. Our understanding is that sign in works with free public credentials |
