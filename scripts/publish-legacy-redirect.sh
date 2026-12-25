#!/usr/bin/env bash
# Rebuild the pages-redirect branch so the old /oaw-directory/ URL redirects to
# the root site and keeps the old data files for existing partner bindings.
set -euo pipefail

if [ -z "${GITHUB_TOKEN:-}" ] || [ -z "${GITHUB_REPOSITORY:-}" ]; then
  echo "GITHUB_TOKEN and GITHUB_REPOSITORY are required" >&2
  exit 1
fi

stage=$(mktemp -d)
git archive HEAD -- . ':(exclude).github' ':(exclude)video' ':(exclude)scripts/publish-legacy-redirect.sh' | tar -x -C "$stage"

cat > "$stage/index.html" <<'HTML'
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Open Agentic Web Directory</title>
  <meta http-equiv="refresh" content="0; url=https://oawmoz.github.io/">
  <link rel="canonical" href="https://oawmoz.github.io/">
  <script>location.replace("https://oawmoz.github.io/");</script>
</head>
<body>
  <p><a href="https://oawmoz.github.io/">Open Agentic Web Directory</a></p>
</body>
</html>
HTML

cd "$stage"
git init -q
git checkout -q -b pages-redirect
git add -A
GIT_AUTHOR_NAME="github-actions[bot]" GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com" \
GIT_COMMITTER_NAME="github-actions[bot]" GIT_COMMITTER_EMAIL="41898282+github-actions[bot]@users.noreply.github.com" \
git commit -q -m "chore: redirect old /oaw-directory/ path to the root site"
git push --force "https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" pages-redirect
rm -rf "$stage"
