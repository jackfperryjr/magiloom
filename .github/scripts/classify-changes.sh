#!/usr/bin/env bash
# Decides what a range of commits touches, for release.yml and build.yml:
#   app=true   the desktop/web app changed → tag, package and release
#   site=true  something GitHub Pages serves changed (the app included) → redeploy
#
# Usage: classify-changes.sh <base> <head>     (writes to $GITHUB_OUTPUT if set)
#
# NOT_APP is a denylist on purpose: a path that isn't listed counts as app, so a
# new file type can only ever cost an extra release, never a missed one. Add a
# path here only if it is truly never part of what ships to players.
set -euo pipefail
base="$1"; head="$2"

NOT_APP=(
  '**/*.md'
  'docs/**'                     # landing page, Loomy art, tools-site build output
  'src/tools/**'                # tools site source (built into docs/tools)
  '**/*.test.ts'
  '**/*.test.tsx'               # component tests (vitest)
  'src/renderer/src/test/**'    # their setup and window.dr stand-in
  'vitest.config.mts'
  '.github/**'
  'scripts/**'                  # dev/data scripts; after-pack.js is re-checked below
  'resources/screenshot-*.png'  # README images
  'resources/social-preview.png'
  'supabase/**'
  'magiloom-map.xml'
  'eslint.config.mjs'
  '.prettierrc.json'
  '.prettierignore'
  '.git-blame-ignore-revs'
  'vite.tools.config.ts'
  '.gitignore'
)
# Things under a NOT_APP path that the packaged app does use.
STILL_APP=(
  'scripts/after-pack.js'       # electron-builder afterPack hook
)

excl=(); for p in "${NOT_APP[@]}"; do excl+=(":(exclude,glob)$p"); done
app_files=$(git diff --name-only "$base" "$head" -- . "${excl[@]}")
app_files+=$(git diff --name-only "$base" "$head" -- "${STILL_APP[@]}")
site_files=$(git diff --name-only "$base" "$head" -- docs)

app=false;  [ -n "$app_files" ]  && app=true
site=$app;  [ -n "$site_files" ] && site=true

echo "app=$app site=$site"
[ -n "$app_files" ] && { echo "App files:"; echo "$app_files" | sed 's/^/  /'; }
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "app=$app"   >> "$GITHUB_OUTPUT"
  echo "site=$site" >> "$GITHUB_OUTPUT"
fi
