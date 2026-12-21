#!/usr/bin/env bash
# Read only health check of the two preview sites: status, redirect, headers, CORS and certificate.
#   scripts/live-check.sh
# REGISTRY_URL and COPILOT_URL set the sites. The defaults are the preview addresses. The first addresses, registry.eosc.elixir-ireland.ie and copilot.eosc.elixir-ireland.ie, now redirect to them.
# It sends GET, HEAD and OPTIONS requests only, with timeouts, and changes nothing.
# Exit 1 when any line says FAIL. WARN lines need a look but do not fail the run.
set -uo pipefail

REGISTRY_URL=${REGISTRY_URL:-https://registry.elixir-ireland.ie}
COPILOT_URL=${COPILOT_URL:-https://copilot.elixir-ireland.ie}
EVIL=https://evil.example
CURL=(curl -sS --max-time 15 --connect-timeout 8)

fails=0 warns=0
ok() { echo "OK   $*"; }
warn() { echo "WARN $*"; warns=$((warns + 1)); }
fail() { echo "FAIL $*"; fails=$((fails + 1)); }

# header NAME HEADERS prints the value of a header, or nothing.
header() { printf '%s\n' "$2" | tr -d '\r' | grep -i "^$1:" | head -1 | sed -E 's/^[^:]*:[[:space:]]*//'; }

# fetch METHOD URL [curl options] sets CODE and HEADERS.
fetch() {
  local method=$1 url=$2; shift 2
  local out
  if [ "$method" = HEAD ]; then out=$("${CURL[@]}" -I -D - -o /dev/null -w '\nCODE:%{http_code}' "$@" "$url" 2>&1)
  else out=$("${CURL[@]}" -X "$method" -D - -o /dev/null -w '\nCODE:%{http_code}' "$@" "$url" 2>&1)
  fi
  CODE=$(printf '%s\n' "$out" | sed -n 's/^CODE://p' | tail -1)
  HEADERS=$(printf '%s\n' "$out" | sed '/^CODE:/d')
  [ -n "$CODE" ] && [ "$CODE" != 000 ]
}

host_of() { printf '%s' "$1" | sed -E 's#^[a-z]+://##; s#[/:].*$##'; }

expect_200() {
  local label=$1 url=$2
  if fetch GET "$url"; then
    if [ "$CODE" = 200 ]; then ok "$label: $url answers 200"
    elif [ "${CODE:0:1}" = 3 ]; then fail "$label: $url answers $CODE and redirects to '$(header location "$HEADERS")', so set REGISTRY_URL or COPILOT_URL to that address"
    else fail "$label: $url answers $CODE, expected 200"; fi
  else fail "$label: no answer from $url"; fi
}

check_redirect() {
  local label=$1 base=$2 host; host=$(host_of "$base")
  if fetch GET "http://$host/"; then
    local loc; loc=$(header location "$HEADERS")
    case "$CODE" in
      301|302|307|308)
        if printf '%s' "$loc" | grep -qi '^https://'; then ok "$label: http redirects to https ($CODE)"
        else fail "$label: http answers $CODE but redirects to '${loc:-nothing}', not https"; fi ;;
      *) fail "$label: http://$host/ answers $CODE and does not redirect to https" ;;
    esac
  else fail "$label: no answer on plain http for $host"; fi
}

check_headers() {
  local label=$1 url=$2
  if ! fetch HEAD "$url"; then fail "$label: no answer for headers from $url"; return; fi
  local robots hsts nosniff xfo csp
  robots=$(header x-robots-tag "$HEADERS")
  if printf '%s' "$robots" | grep -qi noindex; then ok "$label: X-Robots-Tag has noindex ($robots). Expected on the preview server only, never at a real launch"
  else warn "$label: no X-Robots-Tag noindex. Expected only after a real launch, search engines may now index the preview"; fi
  hsts=$(header strict-transport-security "$HEADERS")
  if [ -n "$hsts" ]; then ok "$label: Strict-Transport-Security is set"; else fail "$label: Strict-Transport-Security is missing"; fi
  nosniff=$(header x-content-type-options "$HEADERS")
  if printf '%s' "$nosniff" | grep -qi nosniff; then ok "$label: X-Content-Type-Options is nosniff"; else fail "$label: X-Content-Type-Options nosniff is missing"; fi
  xfo=$(header x-frame-options "$HEADERS"); csp=$(header content-security-policy "$HEADERS")
  if [ -n "$xfo" ] || printf '%s' "$csp" | grep -qi 'frame-ancestors'; then ok "$label: frame protection is set"
  else fail "$label: neither X-Frame-Options nor CSP frame-ancestors is set"; fi
}

# check_cors LABEL URL METHOD fails when a foreign origin is allowed.
check_cors() {
  local label=$1 url=$2 method=$3
  local extra=(-H "Origin: $EVIL")
  [ "$method" = OPTIONS ] && extra+=(-H "Access-Control-Request-Method: GET")
  if ! fetch "$method" "$url" "${extra[@]}"; then fail "$label: no answer to $method with a foreign Origin"; return; fi
  local acao acac; acao=$(header access-control-allow-origin "$HEADERS"); acac=$(header access-control-allow-credentials "$HEADERS")
  local bad=0
  if [ "$acao" = '*' ]; then fail "$label: $method gives Access-Control-Allow-Origin: * for a foreign origin"; bad=1; fi
  if [ "$acao" = "$EVIL" ]; then fail "$label: $method echoes the foreign origin in Access-Control-Allow-Origin"; bad=1; fi
  if printf '%s' "$acac" | grep -qi true && [ -n "$acao" ] && { [ "$acao" = "$EVIL" ] || [ "$acao" = '*' ]; }; then
    fail "$label: $method allows credentials for a foreign origin"; bad=1
  fi
  [ "$bad" = 0 ] && ok "$label: $method with a foreign Origin gets no CORS permission (HTTP $CODE${acao:+, allow-origin $acao})"
  return 0
}

check_cert() {
  local label=$1 base=$2 host end now days
  host=$(host_of "$base")
  end=$(echo | timeout 15 openssl s_client -connect "$host:443" -servername "$host" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | sed 's/^notAfter=//')
  if [ -z "$end" ]; then fail "$label: could not read the certificate of $host"; return; fi
  days=$(( ( $(date -d "$end" +%s) - $(date +%s) ) / 86400 ))
  if [ "$days" -lt 0 ]; then fail "$label: certificate expired $((-days)) days ago"
  elif [ "$days" -le 14 ]; then warn "$label: certificate expires in $days days ($end)"
  else ok "$label: certificate valid for $days more days"; fi
}

echo "Registry: $REGISTRY_URL"
echo "Copilot:  $COPILOT_URL"
echo

expect_200 "registry /" "$REGISTRY_URL/"
expect_200 "registry /api/copilot/modes" "$REGISTRY_URL/api/copilot/modes"
expect_200 "copilot /health" "$COPILOT_URL/health"

check_redirect registry "$REGISTRY_URL"
check_redirect copilot "$COPILOT_URL"

check_headers registry "$REGISTRY_URL/"
check_headers copilot "$COPILOT_URL/"

check_cors "registry /api/copilot/modes" "$REGISTRY_URL/api/copilot/modes" GET
check_cors "registry /api/copilot/modes" "$REGISTRY_URL/api/copilot/modes" OPTIONS
check_cors "copilot /health" "$COPILOT_URL/health" GET
check_cors "copilot /health" "$COPILOT_URL/health" OPTIONS

check_cert registry "$REGISTRY_URL"
check_cert copilot "$COPILOT_URL"

echo
echo "$fails FAIL, $warns WARN"
[ "$fails" -eq 0 ]
