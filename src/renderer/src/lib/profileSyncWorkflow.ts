// The GitHub Actions workflow Lantern hands out for GitHub → profiles sync. Lives
// in the user's own repo as .github/workflows/lantern-sync.yml; on every push to
// `branch` that touches profiles/, it posts EVERY profiles/*.yaml (a full snapshot,
// which is what lets the server's lock follow the repo) to magiserver's
// POST /sync/profiles with the account's sync token from a repo secret.
//
// Python builds the JSON body because it's on every ubuntu runner and handles
// escaping YAML text correctly, which a hand-rolled shell/jq line tends not to.

export const SYNC_SECRET_NAME = 'LANTERN_SYNC_TOKEN'
export const SYNC_WORKFLOW_PATH = '.github/workflows/lantern-sync.yml'

export function profileSyncWorkflow(server: string, branch = 'main'): string {
  const origin = server.replace(/\/+$/, '')
  return `# Pushes profiles/*.yaml to Lantern whenever they change on ${branch}.
# Needs the repo secret ${SYNC_SECRET_NAME} (Lantern → Settings → Lich → GitHub sync).
name: Sync setups to Lantern

on:
  push:
    branches: [${branch}]
    paths: ['profiles/*.yaml', 'profiles/*.yml', '${SYNC_WORKFLOW_PATH}']
  workflow_dispatch:

concurrency:
  group: lantern-sync
  cancel-in-progress: false

jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Push setup files to Lantern
        env:
          ${SYNC_SECRET_NAME}: \${{ secrets.${SYNC_SECRET_NAME} }}
        run: |
          python3 - <<'PY' > payload.json
          import glob, json, os
          paths = sorted(glob.glob("profiles/*.yaml") + glob.glob("profiles/*.yml"))
          files = [{"name": os.path.basename(p), "content": open(p, encoding="utf-8").read()} for p in paths]
          print(json.dumps({"repo": os.environ["GITHUB_REPOSITORY"], "commit": os.environ["GITHUB_SHA"], "files": files}))
          PY
          echo "Sending $(python3 -c 'import json; print(len(json.load(open("payload.json"))["files"]))') file(s)"
          curl --fail-with-body -sS -X POST "${origin}/sync/profiles" \\
            -H "Authorization: Bearer $${SYNC_SECRET_NAME}" \\
            -H "Content-Type: application/json" \\
            --data-binary @payload.json
`
}
