/**
 * GitHub sync lock matching + workflow text. Run: npm run test:tools
 */
import { isSyncedPath, profileSyncWorkflow } from './profileSyncWorkflow'

let passed = 0
const failures: string[] = []
function eq<T>(name: string, got: T, want: T): void {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++
  else failures.push(`${name} — got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)
}

// ── Lock matching ────────────────────────────────────────────────────────────
const managed = ['profiles/Refia-setup.yaml', 'custom/pick2.lic']
eq('synced setup', isSyncedPath('profiles/Refia-setup.yaml', managed), true)
eq('synced script', isSyncedPath('custom/pick2.lic', managed), true)
eq('case-insensitive', isSyncedPath('custom/PICK2.lic', managed), true)
eq('backslashes', isSyncedPath('custom\\pick2.lic', managed), true)
eq('unsynced script', isSyncedPath('custom/mine.lic', managed), false)
eq('same name, other folder', isSyncedPath('profiles/pick2.lic', managed), false)
eq('nested path never matches', isSyncedPath('custom/x/pick2.lic', ['custom/x/pick2.lic']), false)
eq('other folders never match', isSyncedPath('lib/pick2.lic', ['lib/pick2.lic']), false)
// Older servers list bare profile names.
eq('legacy bare name → profiles/', isSyncedPath('profiles/Refia-setup.yaml', ['Refia-setup.yaml']), true)
eq('legacy bare name ≠ custom/', isSyncedPath('custom/Refia-setup.yaml', ['Refia-setup.yaml']), false)
eq('nothing managed', isSyncedPath('custom/pick2.lic', []), false)

// ── Workflow text ────────────────────────────────────────────────────────────
const wf = profileSyncWorkflow('https://example.test/')
eq('triggers on top-level .lic', wf.includes("'*.lic'"), true)
eq('sends scripts to custom/', wf.includes('"dir": "custom"'), true)
eq('sends setups to profiles/', wf.includes('"dir": "profiles"'), true)
eq('posts to the trimmed origin', /-X POST "([^"]+)"/.exec(wf)?.[1], 'https://example.test/sync/profiles')
eq('secret referenced', wf.includes('${{ secrets.LANTERN_SYNC_TOKEN }}'), true)

if (failures.length) {
  console.error(`\n✗ profileSyncWorkflow: ${failures.length} failed, ${passed} passed`)
  for (const f of failures) console.error(`   ${f}`)
  process.exit(1)
}
console.log(`✓ profileSyncWorkflow: ${passed} passed`)
