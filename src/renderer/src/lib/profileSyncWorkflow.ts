// The GitHub Actions workflow Lantern hands out for GitHub → Lich-file sync. Lives
// in the user's own repo as .github/workflows/lantern-sync.yml; on every push to
// `branch` that touches profiles/ or a top-level .lic, it posts EVERY
// profiles/*.yaml and every top-level *.lic (a full snapshot, which is what lets the
// server's lock follow the repo) to magiserver's POST /sync/profiles with the
// account's sync token from a repo secret. Scripts go to the account's custom/,
// which is where Lich loads a user's own scripts from.
//
// Python builds the JSON body because it's on every ubuntu runner and handles
// escaping YAML text correctly, which a hand-rolled shell/jq line tends not to.

export const SYNC_SECRET_NAME = 'LANTERN_SYNC_TOKEN'
export const SYNC_WORKFLOW_PATH = '.github/workflows/lantern-sync.yml'

/** Is `rel` ("profiles/<name>" / "custom/<name>", as LichFilesEditor lists files)
 *  one the repo owns? `managed` is folder-qualified; a bare name is the older
 *  server's format and means profiles/<name>. */
export function isSyncedPath(rel: string, managed: readonly string[]): boolean {
  const want = rel.replace(/\\/g, '/').toLowerCase()
  if (!/^(profiles|custom)\/[^/]+$/.test(want)) return false
  return managed.some(m => {
    const n = m.replace(/\\/g, '/').toLowerCase()
    return (n.includes('/') ? n : `profiles/${n}`) === want
  })
}

export function profileSyncWorkflow(server: string, branch = 'main'): string {
  const origin = server.replace(/\/+$/, '')
  return `# Pushes profiles/*.yaml and top-level *.lic scripts to Lantern whenever they
# change on ${branch}.
# Needs the repo secret ${SYNC_SECRET_NAME} (Lantern → Settings → Lich → GitHub sync).
name: Sync Lich files to Lantern

on:
  push:
    branches: [${branch}]
    paths: ['profiles/*.yaml', 'profiles/*.yml', '*.lic', '${SYNC_WORKFLOW_PATH}']
  workflow_dispatch:

concurrency:
  group: lantern-sync
  cancel-in-progress: false

jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Push setups and scripts to Lantern
        env:
          ${SYNC_SECRET_NAME}: \${{ secrets.${SYNC_SECRET_NAME} }}
        run: |
          python3 - <<'PY' > payload.json
          import glob, json, os
          def read(p):
              return open(p, encoding="utf-8").read()
          setups = sorted(glob.glob("profiles/*.yaml") + glob.glob("profiles/*.yml"))
          files = [{"dir": "profiles", "name": os.path.basename(p), "content": read(p)} for p in setups]
          files += [{"dir": "custom", "name": p, "content": read(p)} for p in sorted(glob.glob("*.lic"))]
          print(json.dumps({"repo": os.environ["GITHUB_REPOSITORY"], "commit": os.environ["GITHUB_SHA"], "files": files}))
          PY
          echo "Sending $(python3 -c 'import json; print(len(json.load(open("payload.json"))["files"]))') file(s)"
          curl --fail-with-body -sS -X POST "${origin}/sync/profiles" \\
            -H "Authorization: Bearer $${SYNC_SECRET_NAME}" \\
            -H "Content-Type: application/json" \\
            --data-binary @payload.json
`
}
