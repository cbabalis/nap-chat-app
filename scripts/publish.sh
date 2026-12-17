#!/usr/bin/env bash
# Copy the current state of main onto the `release` branch as ONE new commit,
# so a public copy of the project can be updated without exposing main's history.
# Usage: scripts/publish.sh "Short description of this update"
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

[ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || { echo "Switch to main first." >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Commit or stash your changes first." >&2; exit 1; }

msg="${1:-Update}"
tree="$(git rev-parse 'main^{tree}')"

if git rev-parse --verify -q refs/heads/release >/dev/null; then
  [ "$(git rev-parse 'refs/heads/release^{tree}')" != "$tree" ] || { echo "release is already up to date."; exit 0; }
  commit="$(git commit-tree "$tree" -p refs/heads/release -m "$msg")"
else
  commit="$(git commit-tree "$tree" -m "$msg")"
fi
git update-ref refs/heads/release "$commit"
echo "release is now $(git rev-parse --short release). Publish it with:"
echo "  git push publicrepo release:main"
