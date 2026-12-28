/**
 * Event delivery tests: a game:dataBatch must reach game:data listeners exactly as
 * the same chunks sent one message each would, in order and flagged the same.
 *
 * Run: npm run test:tools
 */

import { deliverEvent } from './events'

let passed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) passed++
  else failures.push(name + (detail ? ` — ${detail}` : ''))
}
const eq = (name: string, got: unknown, want: unknown): void =>
  check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)

function table(): { listeners: Map<string, Set<(...a: unknown[]) => void>>; calls: unknown[][] } {
  const calls: unknown[][] = []
  const listeners = new Map<string, Set<(...a: unknown[]) => void>>()
  listeners.set('game:data', new Set([(...a: unknown[]) => void calls.push(['data', ...a])]))
  listeners.set('lich:log', new Set([(...a: unknown[]) => void calls.push(['log', ...a])]))
  return { listeners, calls }
}

{
  const one = table()
  for (const c of ['<nav/>', 'Room', 'You say hi.']) deliverEvent(one.listeners, 'game:data', [c, true])
  const batch = table()
  deliverEvent(batch.listeners, 'game:dataBatch', [['<nav/>', 'Room', 'You say hi.'], true])
  eq('a batch delivers like the chunks one by one', batch.calls, one.calls)
}
{
  const t = table()
  deliverEvent(t.listeners, 'game:dataBatch', [[], true])
  eq('an empty batch delivers nothing', t.calls, [])
  deliverEvent(t.listeners, 'game:dataBatch', ['not a list', true])
  eq('a malformed batch is ignored', t.calls, [])
}
{
  const t = table()
  deliverEvent(t.listeners, 'lich:log', ['started'])
  deliverEvent(t.listeners, 'nobody:listens', ['x'])
  eq('other channels pass straight through', t.calls, [['log', 'started']])
}
{
  // A listener that unsubscribes mid-batch must not change who gets the rest of
  // this delivery (the set is copied per chunk, as for single events).
  const got: string[] = []
  const listeners = new Map<string, Set<(...a: unknown[]) => void>>()
  const set = new Set<(...a: unknown[]) => void>()
  const a = (c: unknown): void => void got.push('a:' + String(c))
  const b = (c: unknown): void => {
    got.push('b:' + String(c))
    set.delete(b)
  }
  set.add(a).add(b)
  listeners.set('game:data', set)
  deliverEvent(listeners, 'game:dataBatch', [['1', '2'], false])
  eq('unsubscribing mid-batch stops later chunks only', got, ['a:1', 'b:1', 'a:2'])
}

if (failures.length) {
  console.error(`✗ events: ${failures.length} failed`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(`✓ events: ${passed} passed`)
