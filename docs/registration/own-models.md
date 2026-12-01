# Models at any address

People can use a model at any OpenAI-compatible address with their own key. The known companies always work. Other hosts need the steps below, and until then people are offered the known companies only. Decision 0006 has the reasons.

## Steps

1. Run `scripts/init-local-secrets.sh` to create `secrets/relay_key`.
2. Copy `docker/egress/blocked-local.conf.example` to `docker/egress/blocked-local.conf`, and list your own ranges in it: the laboratory, the university, the VPN and the public addresses of the server. Git ignores the file.
3. Run `chmod 644 docker/egress/blocked-local.conf`, because Squid reads it without rights over other users' files.
4. Set `COMPOSE_PROFILES=own-models` in `.env` and start the stack again with a full `up`.
5. Add the firewall rule below on the server.
6. Open the Copilot page. It offers any address within ten seconds of the relay being ready.

To turn it off, empty `COMPOSE_PROFILES` and stop `model-relay` and `egress-open`.

## Firewall rule

The proxy checks an address before it connects. A rule on the host is the second check. It belongs in the `DOCKER-USER` chain, for packets from `192.168.238.144/28`. Let answers through, and port 53 to your name server if it is in a blocked range. Then drop every range in `blocked-ranges.conf` and `blocked-local.conf`. For each range:

```
iptables -I DOCKER-USER -s 192.168.238.144/28 -d RANGE -p tcp -m conntrack --ctstate NEW -j DROP
```

`DOCKER-USER` covers other machines. For services on the server itself, add the same rule to `INPUT` with no `-d`, and allow nothing. Check with `docker/egress/test.sh` after a change.

## What the parts can do

| Part | Reads papers | Holds | Reaches |
|---|---|---|---|
| `registry-ws` | No | The key that signs tickets | Copilot |
| `registry-copilot` | Yes | Paper, the person's key and a ticket, for one run | Known hosts by its proxy, and the relay |
| `model-relay` | No | The key that checks tickets | Its proxy only |
| `egress-open` | No | Nothing | Public names on port 443 |

## What remains possible

- **An attacker with an account and a way to break the PDF reader.** They may name their own host for their own run. The paper cannot change that host, but broken code could send what it holds to it: up to 40 calls of 6 MB. It could hold the shared key, our DeepSeek key, and the paper and key of another run at the same moment.
- **Known hosts.** Broken code could send data to an attacker's account at a known company. This was so before.
- **Another run at the same moment.** Broken code that sees its ticket could use up its calls.
- **Blind requests.** Anyone with an account can make the server send a POST that ends in `/chat/completions` to a public host, 30 runs a day. The answer is read for a few fields and never shown whole, but the status shows in which sentence a person gets.
- **Time.** A refused address fails sooner than one that does not answer. Refused addresses are never contacted, so this shows only our rules.
- **Name changes.** A name keeps its first answer for 5 minutes. In the moment it runs out, a check and a connection could see two answers. The relay needs a valid certificate for the name, so no key or paper could be sent, and only the start of a TLS connection to port 443 would arrive. The firewall rule closes this.
- **Public names on our own network.** A machine that has a public address is reached unless its range is in `blocked-local.conf`. The proxy for known hosts does not read that file.
- **Whole providers.** Nobody checks who runs a host. The person agrees to it by name.
- **A restart** of the relay starts the count of 40 calls again. A ticket ends after 30 minutes.
