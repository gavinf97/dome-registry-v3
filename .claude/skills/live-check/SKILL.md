---
name: live-check
description: Check the health of the live preview sites, their headers, CORS and certificate, with scripts/live-check.sh. Use for "is it up", "check the live sites", after every deploy, and weekly. Reports, and never changes the server.
---

# Live check

`scripts/live-check.sh` reads the two preview sites with GET, HEAD and OPTIONS requests only, and changes nothing. A person can run it by hand. The sites are `REGISTRY_URL` and `COPILOT_URL`, with the preview addresses as defaults.

Run it after every deploy and once a week. It takes a few seconds and needs no key.

```
scripts/live-check.sh
scripts/prompts-check.sh --live
```

The second command checks that the versions of the Copilot modes online are the ones in the repositories.

## What it checks

- The Registry front page, `/api/copilot/modes` and the Copilot `/health` answer 200.
- Plain http redirects to https.
- `Strict-Transport-Security`, `X-Content-Type-Options` and a frame protection are set.
- A request from a foreign origin, `https://evil.example`, gets no CORS permission: no `Access-Control-Allow-Origin` of `*`, none that repeats the foreign origin, and no credentials for it. It sends both a GET and a preflight.
- The certificate has more than 14 days left.

## Read the result

| Line | Meaning | What to do |
|---|---|---|
| WARN no X-Robots-Tag noindex | The preview server asks search engines to stay away, and this header is gone | Tell the maintainer. It is a problem on the preview and normal only after a real launch |
| OK X-Robots-Tag has noindex | Normal on the preview. It must not carry to a real launch | Nothing |
| FAIL answers 3xx | The address moved, as the first addresses did when the final names were set | Set `REGISTRY_URL` or `COPILOT_URL` to the address in the message, and tell the maintainer if the move is new |
| FAIL answers 502, 503 or no answer | A site is down or restarting | Wait a minute and run again. If it stays, report it and suggest `./deploy.sh rollback <app>` from the `deploy` skill, which the maintainer must approve |
| FAIL header missing | The reverse proxy lost a header, often after a change of the Caddyfile | Report it. Do not edit the server |
| FAIL CORS | A foreign origin is allowed. This is a security fault | Report it first and clearly. Run the `security-check` skill on the last change |
| WARN certificate expires | Renewal may be failing | Report it, with the number of days |

## Rules

- Escalate, do not fix. This skill never changes a file on the server, a Caddyfile or an environment setting without a yes from the maintainer in the current conversation.
- Do not run the check against the v1 Registry. It is another project.
- End the reply with a plain list for the maintainer: each FAIL and WARN word for word, and what you suggest. If there is none, say that all lines were OK and when you ran it.
