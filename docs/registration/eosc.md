# Register with the EOSC EU Node

This route needs two approvals by the EU Node team. Your organisation joins as a Contributor, and then the service is registered. Start early, because the time is not published. ORCID and Life Science Login cover testing until then.

## Steps

1. Ask the EU Node team for Contributor status for `ORGANISATION_NAME`, using the first text below.
2. After approval, request the login client with the second text.
3. Put the client id in `REGISTRY_EOSC_CLIENT_ID`.
4. Put the client secret in the file `secrets/oidc_eosc_secret` with mode 600.
5. Add `eosc` to `REGISTRY_PROVIDERS` and restart the API.

## Text 1: Contributor request

> `ORGANISATION_NAME` would like to contribute the DOME Registry to the EOSC EU Node. The Registry is a public database of reports on supervised machine learning methods in biology. It follows the DOME recommendations on data, optimisation, model and evaluation. It is used by authors, reviewers and journals in several countries, and its entries are open under CC BY 4.0.
>
> The Registry serves more than one country and more than one discipline: `LIST_PARTNER_COUNTRIES`, `LIST_DISCIPLINES`. Please tell us which evidence you need for eligibility.

## Text 2: Service and login client

| Field | Value |
|---|---|
| Service name | DOME Registry |
| Service URL | `https://REGISTRY_HOST` |
| Protocol | OpenID Connect, authorization code flow |
| Client type | Confidential, with a client secret |
| PKCE | S256 |
| Token endpoint login | `client_secret_post` |
| Redirect URI | `https://REGISTRY_HOST/api/auth/callback/eosc` |
| Scopes | `openid profile email voperson_id` |
| Refresh tokens | Not needed |
| Privacy notice | `https://REGISTRY_HOST/PRIVACY_PAGE` |

> The DOME Registry asks for login with the EOSC EU Node so that researchers can write and review reports with their institutional account. Reading needs no login. The subject identifies the account. The name and email claims fill in the profile on first sign in. The person can change both, and the email address is used only after the person confirms it in the Registry.

## Questions to send with the request

1. Can people with a Life Science Login account sign in through the EU Node?
2. Discovery lists public and pairwise subjects. Will our client receive public subjects, and does `sub` stay the same if the client is registered again?
3. Is `voperson_id` the same as `sub`? We use only the issuer and `sub` to match accounts. If `sub` is stable we will drop the `voperson_id` scope.
4. Is there a test environment, and what is its issuer?
5. Is there a logout address? Discovery lists none.

## Settings

| Setting | Value |
|---|---|
| Issuer | `https://proxy.aai.open-science-cloud.ec.europa.eu` with no last slash |
| Admin entry | `https://proxy.aai.open-science-cloud.ec.europa.eu\|SUBJECT` in `REGISTRY_ADMINS` |
| Logout | The Registry ends its own session. The EU Node session stays open |
| ORCID claim | Ignored. A verified ORCID iD comes only from signing in with ORCID |

## Privacy notice

- We store the subject identifier, the name, an email address if the person keeps it, and the sign in dates.
- We do not store `voperson_id`, affiliation, entitlement or ORCID claims.
- The legal basis, the retention period and the data controller are `TO BE SET BY DATA_CONTROLLER_NAME`.
- Names appear on public pages when the person has turned on "Show my name". Email addresses are never public. Administrators can see them.
- A person can download their data or delete the account.
- Data is stored at `HOSTING_LOCATION`.
- Contact: `PRIVACY_CONTACT_EMAIL`.

## Contacts

| Role | Value |
|---|---|
| Organisation representative | `REPRESENTATIVE_NAME`, `REPRESENTATIVE_EMAIL` |
| Technical | `TECHNICAL_CONTACT_NAME`, `TECHNICAL_CONTACT_EMAIL` |
| Security | `SECURITY_CONTACT_EMAIL` |
| Support | `SUPPORT_CONTACT_EMAIL` |

## What was checked

| Point | State |
|---|---|
| Issuer, endpoints, S256, the four scopes, `client_secret_post`, no logout address | Verified in the public discovery document, 2026-11-30 |
| `voperson_id` and `eduperson_orcid` are listed as claims | Verified in the same document |
| Our code can start a login from that document | Verified, 2026-11-30 |
| The two approvals and the eligibility wording | Taken from the project plan. Confirm with the EU Node team |
| Forms, field names and timing | Unverified |
| Subject type given to our client | Unverified |
| A login with real credentials | Unverified |
