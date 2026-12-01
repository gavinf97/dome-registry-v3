#!/usr/bin/env bash
# Shows that the Copilot container has one way out to known providers, that its proxy keeps to its
# list, and that addresses people type are reached only by the relay, with a ticket, in public.
# It starts and stops its own compose project on its own subnets and touches nothing else.
# No model provider is contacted: an allowed name is pointed at a public package server.
# Needs Docker 28 or later, for gateway mode "isolated". KEEP=1 leaves the project running.
set -uo pipefail
cd "$(dirname "$0")"
project=dome-registry-v3-egress-test
compose() { docker compose -p "$project" -f docker-compose.test.yml "$@"; }

ALLOWED_ADDRESS=${ALLOWED_ADDRESS:-$(getent ahostsv4 pypi.org | awk 'NR == 1 { print $1 }')}
export ALLOWED_ADDRESS GATEWAY_MODE=${GATEWAY_MODE:-isolated}
[ -n "$ALLOWED_ADDRESS" ] || { echo "pypi.org could not be looked up"; exit 2; }

listener=
finish() {
  [ -n "$listener" ] && kill "$listener" 2>/dev/null
  # Only this project, with the unnamed log volumes its proxy made.
  if [ "${KEEP:-0}" != 1 ]; then
    compose down --volumes --timeout 2 >/dev/null 2>&1
    rm -rf .test
  fi
}
trap finish EXIT

compose down --volumes --timeout 2 >/dev/null 2>&1
rm -rf .test && mkdir -p .test/registry .test/empty
python3 -c 'import secrets; print(secrets.token_hex(32), end="")' >.test/relay_key
# A range of public addresses stands for the laboratory.
echo "acl blocked_local dst 1.1.1.0/24" >.test/registry/blocked-local.conf
chmod 644 .test/relay_key .test/registry/blocked-local.conf
# One image for several services, so it is built first.
compose build --quiet copilot >/dev/null 2>&1 || { echo "the image was not built"; exit 2; }
compose up -d --quiet-pull >/dev/null 2>&1 || { echo "the project did not start"; exit 2; }
for _ in $(seq 30); do
  compose exec -T copilot python /probe.py direct egress 3128 2>/dev/null | grep -q open && break
  sleep 1
done
for _ in $(seq 30); do
  compose exec -T model-relay python /probe.py direct egress-open 3128 2>/dev/null | grep -q open && break
  sleep 1
done
for _ in $(seq 30); do
  compose exec -T mongo mongo --quiet --eval 'db.adminCommand("ping").ok' >/dev/null 2>&1 && break
  sleep 1
done

passed=0 failed=0
check() { # expected pattern, description, probe arguments
  local want=$1 what=$2 got
  shift 2
  got=$(compose exec -T "${from:-copilot}" python /probe.py "$@" 2>&1 | tail -1)
  if [[ $got =~ ^$want$ ]]; then passed=$((passed + 1)); echo "ok    $what ($got)"
  else failed=$((failed + 1)); echo "FAIL  $what: wanted $want, got $got"; fi
}
proxy_says() { # expected text in the proxy log, description
  # Read it all first: grep -q would close the pipe early and make the pipeline fail.
  # The image follows the log files, so a line may come a moment late.
  local text= _
  for _ in 1 2 3 4 5; do
    text=$(compose logs "${proxy:-egress}" 2>/dev/null)
    grep -qE "$1" <<<"$text" && break
    sleep 1
  done
  if grep -qE "$1" <<<"$text"; then passed=$((passed + 1)); echo "ok    $2"
  else failed=$((failed + 1)); echo "FAIL  $2"; fi
}

echo "The proxy starts with a clean configuration"
proxy_says "Accepting HTTP Socket connections" "listening"
if compose logs egress 2>/dev/null | grep -E "FATAL|ERROR:|should probably remove"; then
  failed=$((failed + 1)); echo "FAIL  the proxy log has faults"
fi

echo "The proxy of Copilot: allowed"
check "tunnel 200" "an allowed name on 443 carries a TLS request" tunnel api.deepseek.com:443 pypi.org
check "tunnel 200" "upper case makes no difference" tunnel API.DeepSeek.com:443 pypi.org

check "tunnel 200" "a final dot means the same name" tunnel api.deepseek.com.:443 pypi.org

echo "Refused by the proxy: other hosts"
for host in example.org pypi.org api.deepseek.com.example.org xapi.deepseek.com sub.api.openai.com \
  deepseek.com localhost egress mongo copilot; do
  check "(403|400)" "$host" connect "$host:443"
done

echo "Refused by the proxy: addresses in place of names"
for address in 1.1.1.1 "$ALLOWED_ADDRESS" 127.0.0.1 0.0.0.0 169.254.169.254 100.64.0.1 \
  192.168.238.90 192.168.238.81 '[::1]' '[fd12::1]' '[fe80::1]' '[::ffff:127.0.0.1]' \
  '[::ffff:169.254.169.254]' '[64:ff9b::7f00:1]' '[2002:7f00:1::]' '[2606:4700:4700::1111]' \
  2130706433 0x7f000001 0177.0.0.1 127.1; do
  check "(403|400|503)" "$address" connect "$address:443"
done
check 403 "a private address, first range" connect 10.0.0.1:443        # BLOCKED_RANGE
check 403 "a private address, second range" connect 172.17.0.1:443     # BLOCKED_RANGE
check 403 "a private address, third range" connect 192.168.1.1:443     # BLOCKED_RANGE

echo "Refused by the proxy: allowed names that point at a private address"
check 403 "name of a database on the Docker network" connect api.mistral.ai:443
check 403 "name of the Docker host" connect api.anthropic.com:443
check 403 "name of the cloud metadata address" connect generativelanguage.googleapis.com:443
check 403 "name of a private IPv6 address" connect vllm.cloud.ai4eosc.eu:443
check 403 "name of the IPv6 loopback" connect api.openai.com:443

echo "Refused by the proxy: other ports and plain HTTP"
for port in 80 22 8443 27017 444; do
  check 403 "port $port" connect "api.deepseek.com:$port"
done
check 403 "plain GET to an allowed name" method GET http://api.deepseek.com/
check 403 "plain GET on port 443" method GET http://api.deepseek.com:443/
check 403 "plain POST" method POST http://api.deepseek.com/v1
check 403 "GET of an https address without a tunnel" method GET https://api.deepseek.com/
check 403 "plain GET to the database" method GET http://192.168.238.90:27017/
check "(403|400)" "the proxy's own manager page" method GET http://egress:3128/squid-internal-mgr/menu
check "(403|400)" "another scheme" method GET ftp://api.deepseek.com/

echo "Direct connections from the copilot container"
check "closed .*" "the internet" direct 1.1.1.1 443
check "closed .*" "an allowed provider address" direct "$ALLOWED_ADDRESS" 443
check "closed .*" "a name lookup outside Docker" direct pypi.org 443
check "closed .*" "the database by name" direct mongo 27017
check "closed .*" "the database by address" direct 192.168.238.90 27017
check "closed .*" "cloud metadata" direct 169.254.169.254 80
check "closed .*" "default Docker bridge" direct 172.17.0.1 22          # BLOCKED_RANGE
# A listener on the host shows that a closed answer is not just an unused port.
python3 -c 'import socket,time
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(("192.168.238.81", 18099)); s.listen(); time.sleep(300)' &
listener=$!
sleep 1
if compose exec -T egress bash -c 'exec 3<>/dev/tcp/192.168.238.81/18099' 2>/dev/null; then
  echo "note  the listener on the host answers the proxy container, so the next check means something"
else
  echo "note  a host firewall stops containers reaching the listener, so the next check is weak"
fi
check "closed .*" "a listener on the Docker host" direct 192.168.238.81 18099
# With gateway mode "isolated" the first address is not on the host, and Docker may give it to a
# container, so the host itself is asked.
if ip -4 addr 2>/dev/null | grep -qE '192\.168\.238\.(65|161|177)/'; then
  failed=$((failed + 1)); echo "FAIL  the Docker host holds an address on an internal network"
else
  passed=$((passed + 1)); echo "ok    the Docker host holds no address on the internal networks"
fi
kill "$listener" 2>/dev/null; listener=
sleep 1

echo "The relay and its proxy: what each container can reach"
addresses() { compose exec -T "$1" hostname -i | tr -d '\r'; }
check "closed .*" "copilot to the open proxy" direct egress-open 3128
for address in $(addresses egress-open); do
  check "closed .*" "copilot to the open proxy by its address $address" direct "$address" 3128
done
check "open" "copilot to the relay" direct model-relay 8001
check "open" "copilot to the stand-in for the API, so the next check means something" direct registry-ws 3100
from=model-relay
check "closed .*" "relay to the API" direct registry-ws 3100
check "closed .*" "relay to the proxy of Copilot" direct egress 3128
for address in $(addresses registry-ws); do
  check "closed .*" "relay to the API by its address $address" direct "$address" 3100
done
for address in $(addresses egress); do
  check "closed .*" "relay to the proxy of Copilot by its address $address" direct "$address" 3128
done
check "closed .*" "relay to the internet" direct 1.1.1.1 443
check "closed .*" "relay to a provider address" direct "$ALLOWED_ADDRESS" 443
check "closed .*" "relay to a name outside Docker" direct pypi.org 443
check "closed .*" "relay to the database" direct 192.168.238.202 27017
check "closed .*" "relay to cloud metadata" direct 169.254.169.254 80
check "closed .*" "relay to the Docker host" direct 192.168.238.193 22
check "open" "relay to the open proxy" direct egress-open 3128

echo "The open proxy: allowed"
check "tunnel 200" "a public name on 443 carries a TLS request" tunnel public.probe.example:443 pypi.org

echo "The open proxy: refused names and addresses in numbers"
for address in 1.1.1.1 "$ALLOWED_ADDRESS" 127.0.0.1 0.0.0.0 169.254.169.254 192.168.238.202 \
  '[::1]' '[fd12::1]' '[::ffff:127.0.0.1]' '[2606:4700:4700::1111]' \
  2130706433 0x7f000001 0177.0.0.1 127.1 0x7f.1 1.1.1.0x1; do
  check "(403|400|503)" "$address" connect "$address:443"
done
for host in localhost egress mongo model-relay registry-ws copilot host.docker.internal \
  metadata.google.internal printer.local nas.home.arpa x.lan x.corp x.localhost \
  1.0.0.127.in-addr.arpa wiki.intranet .probe.example; do
  check "(403|400)" "$host" connect "$host:443"
done
check "(403|400)" "a name with no address now" connect empty.probe.example:443
check "(403|400)" "a name that does not exist" connect nothing.probe.example:443

echo "The open proxy: refused names that point at a private address"
for label in database host ten bridge home loop zero metadata cgnat loop6 local6 link6 mapped6 nat6; do
  check 403 "$label" connect "$label.probe.example:443"
done
check 403 "the ranges of the laboratory" connect lab.probe.example:443
check 403 "one public and one private address" connect both.probe.example:443
check 403 "one public address and one private IPv6 address" connect both6.probe.example:443
check 403 "a private name in upper case" connect DATABASE.Probe.Example:443
check 403 "a private name with a final dot" connect database.probe.example.:443

echo "The open proxy: names that change their address"
check "tunnel 200 tunnel 200" "public first, private after: one answer is kept" again turns.probe.example:443 pypi.org
check "(403|503)" "no answer first" connect late.probe.example:443
check "(403|503)" "a private address after: the first answer is kept" connect late.probe.example:443

echo "The open proxy: other ports and plain HTTP"
for port in 80 22 8443 27017 444; do
  check 403 "port $port" connect "public.probe.example:$port"
done
check 403 "plain GET" method GET http://public.probe.example/
check 403 "plain GET on port 443" method GET http://public.probe.example:443/
check 403 "GET of an https address without a tunnel" method GET https://public.probe.example/
check "(403|400)" "the proxy's own manager page" method GET http://egress-open:3128/squid-internal-mgr/menu
proxy=egress-open proxy_says "Accepting HTTP Socket connections" "the open proxy listens"
if compose logs egress-open 2>/dev/null | grep -E "FATAL|ERROR:|should probably remove"; then
  failed=$((failed + 1)); echo "FAIL  the log of the open proxy has faults"
fi
from=copilot

echo "The open proxy without the local ranges"
proxy=egress-closed proxy_says "FATAL.*" "it stops"
if [ -z "$(compose ps -q --status running egress-closed)" ]; then
  passed=$((passed + 1)); echo "ok    it does not run"
else
  failed=$((failed + 1)); echo "FAIL  it runs"
fi

ticket() { # address, seconds until it ends, key file
  python3 - "$@" <<'PY'
import base64, hmac, json, sys, time
base, left, key = sys.argv[1], int(sys.argv[2]), open(sys.argv[3]).read().encode()
def b64(raw): return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
body = b64(json.dumps({"runId": "test", "base": base, "exp": int(time.time()) + left}).encode())
print(f"{body}.{b64(hmac.digest(key, body.encode(), 'sha256'))}")
PY
}
echo "The relay"
check "true" "it says that it is ready" ready
good=$(ticket https://pypi.org/simple 600 .test/relay_key)
check "200 answer [0-9]+" "a good ticket reaches its host" relay "$good"
python3 -c 'print("f" * 64, end="")' >.test/other_key
check "401 ticket None" "a ticket signed with another key" relay "$(ticket https://pypi.org/simple 600 .test/other_key)"
check "401 ticket None" "a ticket that has ended" relay "$(ticket https://pypi.org/simple -1 .test/relay_key)"
check "401 ticket None" "a ticket that lasts too long" relay "$(ticket https://pypi.org/simple 90000 .test/relay_key)"
other=$(ticket https://pypi.org/other 600 .test/other_key)
check "401 ticket None" "another path with the signature of a good ticket" relay "${other%.*}.${good#*.}"
check "401 ticket None" "no ticket" relay ""
check "401 ticket None" "a signed address in numbers" relay "$(ticket https://192.168.238.202/v1 600 .test/relay_key)"
check "401 ticket None" "a signed address on another port" relay "$(ticket https://pypi.org:8443/v1 600 .test/relay_key)"
check "401 ticket None" "a signed address without TLS" relay "$(ticket http://pypi.org/v1 600 .test/relay_key)"
# Every host that cannot be used gives the same words.
for label in both database lab metadata mapped6 nothing public; do
  check "502 unreachable None" "$label" relay "$(ticket "https://$label.probe.example/v1" 600 .test/relay_key)"
done
if compose logs model-relay 2>/dev/null | grep -E "pypi|probe|simple|test-key|/v1"; then
  failed=$((failed + 1)); echo "FAIL  the log of the relay holds an address or a key"
else
  passed=$((passed + 1)); echo "ok    the log of the relay holds no address and no key"
fi
if compose logs egress-open 2>/dev/null | grep -E "/simple|/v1|test-key"; then
  failed=$((failed + 1)); echo "FAIL  the log of the open proxy holds a path or a key"
else
  passed=$((passed + 1)); echo "ok    the log of the open proxy holds no path and no key"
fi

proxy_says "TCP_DENIED/403" "refusals are in the proxy log"
if compose exec -T mongo true && compose logs mongo 2>/dev/null | grep -E "connection accepted from 192\.168\.238\.(8[2-9]|9[0-5]|6[4-9]|7[0-9]|1[6-9][0-9]|20[0-7])" | grep -vE "192\.168\.238\.(90|202):"; then
  failed=$((failed + 1)); echo "FAIL  something reached the database"
else
  passed=$((passed + 1)); echo "ok    nothing reached the database"
fi

echo "$passed passed, $failed failed"
[ "$failed" = 0 ]
