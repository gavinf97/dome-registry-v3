#!/usr/bin/env bash
# Saves the state of every worktree to GitHub, for a computer that crashes.
# It does not touch any branch, index or file that someone is working on. Each worktree gets a
# snapshot commit on origin as checkpoint/<branch>. Ignored files, such as secrets, are left out.
# Usage: scripts/checkpoint.sh          once
#        scripts/checkpoint.sh --loop   every 5 minutes until stopped
set -uo pipefail
main="$(cd "$(dirname "$0")/.." && pwd)"

scan() { docker run --rm -i zricethezav/gitleaks:v8.30.0 stdin --redact --no-banner >/dev/null 2>&1; }

snapshot() {
  local dir="$1" branch index tree base commit ref last
  branch="$(git -C "$dir" branch --show-current)"
  [ -n "$branch" ] || return 0
  ref="refs/checkpoints/$branch"
  index="$(mktemp)"
  if ! cp "$(git -C "$dir" rev-parse --path-format=absolute --git-path index)" "$index"; then return 1; fi
  if ! GIT_INDEX_FILE="$index" git -C "$dir" add -A 2>/dev/null; then
    echo "$branch: busy, next time"
    unlink "$index"
    return 0
  fi
  tree="$(GIT_INDEX_FILE="$index" git -C "$dir" write-tree)"
  unlink "$index"
  base="$(git -C "$dir" rev-parse HEAD)"
  last="$(git -C "$dir" rev-parse -q --verify "$ref" || true)"
  if [ -n "$last" ] && [ "$(git -C "$dir" rev-parse "$last^{tree}")" = "$tree" ] &&
    [ "$(git -C "$dir" rev-parse "$last^")" = "$base" ]; then
    echo "$branch: no change"
    return 0
  fi
  # Everything that is not on GitHub's main yet, so commits that were never pushed are scanned too.
  if ! git -C "$dir" diff --no-color -U0 --diff-filter=d origin/main "$tree" | scan; then
    echo "$branch: NOT SAVED, the secret scan found something or could not run"
    return 1
  fi
  commit="$(git -C "$dir" commit-tree "$tree" -p "$base" -m "Checkpoint of $branch, $(date -u +%FT%TZ)")"
  if git -C "$dir" push -q --force origin "$commit:refs/heads/checkpoint/$branch"; then
    git -C "$dir" update-ref "$ref" "$commit"
    echo "$branch: saved $(git -C "$dir" rev-parse --short "$commit")"
  else
    echo "$branch: NOT PUSHED"
    return 1
  fi
}

once() {
  local dir failed=0
  git -C "$main" fetch -q origin main || true
  while read -r dir; do snapshot "$dir" || failed=1; done \
    < <(git -C "$main" worktree list --porcelain | sed -n 's/^worktree //p')
  return "$failed"
}

if [ "${1:-}" = "--loop" ]; then
  while true; do
    echo "--- $(date +%T)"
    once
    sleep 300
  done
else
  once
fi
