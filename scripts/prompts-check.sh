#!/usr/bin/env bash
# Checks that the Copilot prompts are the same in DOME Registry v3 and DOME Copilot.
#   scripts/prompts-check.sh            files, versions and local tags
#   scripts/prompts-check.sh --remote   also asks GitHub for the tags
#   scripts/prompts-check.sh --live     also compares with the live Registry
# COPILOT_REPO sets the path of DOME Copilot, ../dome-copilot-local by default.
# REGISTRY_URL sets the live Registry, https://registry.elixir-ireland.ie by default.
# Read only. It never pushes, tags or changes a file.
set -euo pipefail

here=$(cd "$(dirname "$0")/.." && pwd)
copilot=${COPILOT_REPO:-$here/../dome-copilot-local}
registry_url=${REGISTRY_URL:-https://registry.elixir-ireland.ie}
v3_prompts=$here/registry-copilot/copilot/prompts
cp_prompts=$copilot/src/dome_copilot/core/prompts

remote=0 live=0
for arg in "$@"; do
  case "$arg" in
    --remote) remote=1 ;;
    --live) live=1 ;;
    -h|--help) sed -n 2,9p "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "FAIL unknown option $arg" >&2; exit 2 ;;
  esac
done

fails=0
ok() { echo "OK   $*"; }
fail() { echo "FAIL $*"; fails=$((fails + 1)); }

# Prints the version in a version.json, with jq or Python.
version_of() {
  if command -v jq >/dev/null 2>&1; then jq -r '.version // empty' "$1"
  else python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("version",""))' "$1"
  fi
}

[ -d "$v3_prompts" ] || { echo "FAIL no prompt folder at $v3_prompts"; exit 1; }
[ -d "$cp_prompts" ] || { echo "FAIL no prompt folder at $cp_prompts (set COPILOT_REPO)"; exit 1; }

# (a) the two folders are identical
if diff_out=$(diff -rq -x __pycache__ "$v3_prompts" "$cp_prompts" 2>&1); then
  ok "prompt files are identical in both repositories"
else
  while IFS= read -r line; do fail "files differ: $line"; done <<< "$diff_out"
fi

# (b) versions agree, and (c) the tags exist
remote_tags=""
if [ "$remote" = 1 ]; then
  if remote_tags=$(git -C "$copilot" ls-remote --tags origin 'prompts-*' 2>/dev/null); then :
  else fail "could not read the tags on GitHub"; remote_tags=""; remote=0; fi
fi
local_tags=$(git -C "$copilot" tag --list 'prompts-*' 2>/dev/null || true)

modes=()
for f in "$v3_prompts"/*/version.json; do modes+=("$(basename "$(dirname "$f")")"); done
[ "${#modes[@]}" -gt 0 ] || fail "no mode has a version.json in $v3_prompts"

declare -A repo_version
for mode in "${modes[@]}"; do
  a=$(version_of "$v3_prompts/$mode/version.json")
  if [ -f "$cp_prompts/$mode/version.json" ]; then b=$(version_of "$cp_prompts/$mode/version.json"); else b=""; fi
  repo_version[$mode]=$a
  if [ -z "$a" ] || [ "$a" != "$b" ]; then
    fail "$mode: version is '${a:-none}' in Registry v3 and '${b:-none}' in Copilot"
    continue
  fi
  ok "$mode: version $a in both"
  tag="prompts-$mode-$a"
  if grep -qx "$tag" <<< "$local_tags"; then ok "$tag exists in the local Copilot repository"
  else fail "tag $tag is missing in the local Copilot repository (tag only after the maintainer says yes)"; fi
  if [ "$remote" = 1 ]; then
    if grep -q "refs/tags/$tag\$" <<< "$remote_tags"; then ok "$tag exists on GitHub"
    else fail "tag $tag is missing on GitHub"; fi
  fi
done

# (d) the live Registry reports the same versions
if [ "$live" = 1 ]; then
  body=$(curl -sS --max-time 15 --connect-timeout 8 -f "$registry_url/api/copilot/modes" 2>&1) || { fail "live: could not read $registry_url/api/copilot/modes"; body=""; }
  if [ -n "$body" ]; then
    for mode in "${modes[@]}"; do
      if command -v jq >/dev/null 2>&1; then lv=$(jq -r --arg m "$mode" '.modes[]? | select(.id==$m) | .version' <<< "$body")
      else lv=$(python3 -c 'import json,sys; d=json.loads(sys.argv[1]); print(next((m.get("version","") for m in d.get("modes",[]) if m.get("id")==sys.argv[2]),""))' "$body" "$mode")
      fi
      # The modes list may leave out the paper details mode, which has no choice of its own.
      if [ -z "$lv" ]; then
        if [ "$mode" = details ]; then echo "SKIP details is not listed by the live Registry"; else fail "live: mode $mode is not listed"; fi
      elif [ "$lv" = "${repo_version[$mode]}" ]; then ok "live: $mode $lv matches the repository"
      else fail "live: $mode is $lv online and ${repo_version[$mode]} in the repository (deploy, or the repository moved on)"; fi
    done
  fi
fi

echo
if [ "$fails" -gt 0 ]; then echo "$fails problem(s) found"; exit 1; fi
echo "All checks passed"
