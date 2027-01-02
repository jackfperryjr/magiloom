/* Checks for lib/missionControl — bundled and run by scripts/run-tests.js. */
import {
  ATTENTION_MS,
  EMPTY_CONTROL,
  attention,
  controlReducer,
  elapsed,
  eventFeed,
  modeSummary,
  roomParts,
  type ControlEntry,
  type ControlEvent,
} from './missionControl'

let failures = 0
const check = (label: string, cond: boolean) => {
  if (!cond) {
    console.error(`FAIL ${label}`)
    failures++
  }
}

const T = 1_000_000_000
const entry = (conn: string, name: string, more: Partial<ControlEntry> = {}): ControlEntry => ({
  conn,
  name,
  connected: true,
  mode: 'scripted',
  scripts: [],
  activity: null,
  t2: null,
  hunt: null,
  room: null,
  vitals: {},
  hidden: false,
  invisible: false,
  dead: false,
  posture: null,
  rtUntil: null,
  castUntil: null,
  skills: [],
  lines: [],
  events: [],
  updatedAt: T,
  ...more,
})
const ev = (at: number, kind: string, level: ControlEvent['level'] = 'warn'): ControlEvent => ({ at, kind, level, text: kind })

// The list
let s = controlReducer(EMPTY_CONTROL, { type: 'snapshot', entries: [entry('b', 'Refia'), entry('a', 'Cathyrine')], serverNow: T + 5000 }, T)
check('snapshot goes live, in name order', s.link === 'live' && s.chars.map(c => c.name).join() === 'Cathyrine,Refia')
check('clock skew', s.skew === 5000)
s = controlReducer(s, { type: 'update', entry: entry('b', 'Refia', { mode: 'hand' }) }, T)
check('update replaces in place', s.chars.length === 2 && s.chars[1]!.mode === 'hand')
check('summary', modeSummary(s.chars) === '1 scripted · 1 by hand')
s = controlReducer(s, { type: 'remove', conn: 'b' }, T)
check('departure is an event', eventFeed(s)[0]?.name === 'Refia' && eventFeed(s)[0]?.at === T + 5000)
s = controlReducer(s, { type: 'update', entry: entry('c', 'Refia') }, T)
check('back under a new session: no departure', eventFeed(s).length === 0)
s = controlReducer(s, { type: 'link', link: 'lost' }, T)
check('cards survive a dropped link', s.chars.length === 2 && s.link === 'lost')
s = controlReducer(s, { type: 'snapshot', entries: [entry('a', 'Cathyrine')] }, T)
check('gone during a drop counts as leaving', s.departed.some(d => d.name === 'Refia') && s.skew === 5000)

// What needs the player
check('nothing wrong', attention(entry('a', 'A', { events: [ev(T, 'locked', 'info')] }), T) === null)
check('recent error flags', attention(entry('a', 'A', { events: [ev(T, 'error')] }), T + 1000)?.kind === 'error')
check('old error does not', attention(entry('a', 'A', { events: [ev(T, 'error')] }), T + ATTENTION_MS + 1) === null)
check('death lasts as long as it does', attention(entry('a', 'A', { dead: true, events: [ev(T, 'death', 'urgent')] }), T * 2)?.at === T)
check('death is over once alive', attention(entry('a', 'A', { events: [ev(T, 'death', 'urgent')] }), T) === null)
check('idle clears when running again', attention(entry('a', 'A', { mode: 'scripted', events: [ev(T, 'idle')] }), T) === null)
check('idle stands while idle', attention(entry('a', 'A', { mode: 'idle', events: [ev(T, 'idle')] }), T)?.kind === 'idle')
check(
  't2 with new work clears out-of-work',
  attention(entry('a', 'A', { t2: { name: 'x', start: 1, since: T + 1 }, events: [ev(T, 't2-idle')] }), T + 2) === null,
)

// Words
check('elapsed', [-5, 12_000, 240_000, 7_500_000].map(elapsed).join('|') === '0s|12s|4 min|2 h 05 min')
check('room with an area', JSON.stringify(roomParts('[The Crossing, Town Square]')) === '{"room":"Town Square","area":"The Crossing"}')
check('room without one', roomParts('Limbo').room === 'Limbo' && roomParts('Limbo').area === '')

if (failures) process.exit(1)
console.log('missionControl: all checks passed')
