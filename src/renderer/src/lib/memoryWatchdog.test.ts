/**
 * Tab-memory watchdog policy tests. The watchdog reloads the page on its own, so
 * the cases that matter are the ones where it must NOT: in front of the player,
 * right after a load (reload loops), and on a healthy session.
 *
 * Run: npm run test:tools
 */

import { watchdogDecision, watchdogThreshold, MAX_PAGE_AGE_MS, WATCHDOG_GRACE_MS } from './memoryWatchdog'

let passed = 0
const failures: string[] = []
const eq = (name: string, got: unknown, want: unknown): void => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++
  else failures.push(`${name} — got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)
}

const LATE = 2 * 3600_000
const DAY  = MAX_PAGE_AGE_MS

eq('threshold: 1 GB under a 4 GB limit', watchdogThreshold(4096), 1024)
eq('threshold: half a small limit', watchdogThreshold(1024), 512)
eq('threshold: no limit reported', watchdogThreshold(null), 1024)

eq('healthy session', watchdogDecision(40, 4096, true, LATE), 'ok')
eq('no performance.memory, young page', watchdogDecision(null, null, true, LATE), 'ok')
eq('high + hidden → reload', watchdogDecision(1500, 4096, true, LATE), 'reload')
eq('high + visible → never reload in front of the player', watchdogDecision(1500, 4096, false, LATE), 'defer')
eq('critical + visible → warn', watchdogDecision(3200, 4096, false, LATE), 'warn')
eq('high but just loaded → defer (no reload loop)', watchdogDecision(1500, 4096, true, WATCHDOG_GRACE_MS - 1), 'defer')
eq('half of a small limit + hidden → reload', watchdogDecision(600, 1024, true, LATE), 'reload')

eq('a day old + hidden → reload', watchdogDecision(40, 4096, true, DAY), 'reload')
eq('a day old, no heap reading (Firefox) + hidden → reload', watchdogDecision(null, null, true, DAY), 'reload')
eq('a day old + visible → wait for the player to look away', watchdogDecision(40, 4096, false, DAY), 'defer')
eq('just under a day → ok', watchdogDecision(40, 4096, true, DAY - 1), 'ok')

if (failures.length) {
  console.error(`✗ memoryWatchdog: ${failures.length} failed`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(`✓ memoryWatchdog: ${passed} passed`)
