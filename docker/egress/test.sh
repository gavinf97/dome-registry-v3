#!/usr/bin/env bash
# Shows that the Copilot container has one way out, and that the proxy keeps to its list.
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
  [ "${KEEP:-0}" = 1 ] || compose down --volumes --timeout 2 >/dev/null 2>&1
}
trap finish EXIT

compose down --volumes --timeout 2 >/dev/null 2>&1
compose up -d --build --quiet-pull >/dev/null 2>&1 || { echo "the project did not start"; exit 2; }
for _ in $(seq 30); do
  compose exec -T copilot python /probe.py direct egress 3128 2>/dev/null | grep -q open && break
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
  got=$(compose exec -T copilot python /probe.py "$@" 2>&1 | tail -1)
  if [[ $got =~ ^$want$ ]]; then passed=$((passed + 1)); echo "ok    $what ($got)"
  else failed=$((failed + 1)); echo "FAIL  $what: wanted $want, got $got"; fi
}
proxy_says() { # expected text in the proxy log, description
  # Read it all first: grep -q would close the pipe early and make the pipeline fail.
  # The image follows the log files, so a line may come a moment late.
  local text= _
  for _ in 1 2 3 4 5; do
    text=$(compose logs egress 2>/dev/null)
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

echo "Allowed"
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
if ip -4 addr 2>/dev/null | grep -q '192\.168\.238\.65/'; then
  failed=$((failed + 1)); echo "FAIL  the Docker host holds an address on the copilot network"
else
  passed=$((passed + 1)); echo "ok    the Docker host holds no address on the copilot network"
fi
kill "$listener" 2>/dev/null; listener=
sleep 1
proxy_says "TCP_DENIED/403" "refusals are in the proxy log"
if compose exec -T mongo true && compose logs mongo 2>/dev/null | grep -E "connection accepted from 192\.168\.238\.(8[2-9]|9[0-5]|6[4-9]|7[0-9])" | grep -v "192.168.238.90"; then
  failed=$((failed + 1)); echo "FAIL  something reached the database"
else
  passed=$((passed + 1)); echo "ok    nothing reached the database"
fi

echo "$passed passed, $failed failed"
[ "$failed" = 0 ]
