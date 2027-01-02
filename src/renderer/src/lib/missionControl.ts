// ── Mission control: the account's live characters, as the page needs them ───────
// The server (magiserver lib/char-status.ts) posts one CharEntry per live character;
// everything here is the pure part between that and the screen: folding the feed into
// a list, picking what needs the player, and putting times and mindstates into words.

export type ControlMode = 'scripted' | 'hand' | 'idle'
export interface ControlEvent {
  at: number
  level: 'info' | 'warn' | 'urgent'
  kind: string
  text: string
}
export interface ControlSkill {
  name: string
  rank: number
  mind: number
  /** Ranks learned since the session first saw the skill. */
  gained: number
}
/** One live character. Mirrors magiserver's CharEntry. */
export interface ControlEntry {
  conn: string
  name: string
  connected: boolean
  mode: ControlMode
  scripts: { name: string; paused: boolean; since: number; background: boolean }[]
  activity: { text: string; detail: string; since: number } | null
  t2: { name: string; start: number | null; since: number } | null
  hunt: { zone: string; minutes: number; left: number | null; since: number } | null
  room: { name: string; id: number | null } | null
  vitals: Partial<Record<'health' | 'mana' | 'stamina' | 'spirit' | 'concentration', number>>
  hidden: boolean
  invisible: boolean
  dead: boolean
  posture: string | null
  rtUntil: number | null
  castUntil: number | null
  skills: ControlSkill[]
  lines: string[]
  events: ControlEvent[]
  updatedAt: number
}

/** `connecting` until the first answer; `lost` while a dropped link is retried. */
export type ControlLink = 'connecting' | 'live' | 'lost' | 'signed-out'

export type ControlMessage =
  | { type: 'snapshot'; entries: ControlEntry[]; serverNow?: number }
  | { type: 'update'; entry: ControlEntry }
  | { type: 'remove'; conn: string }
  | { type: 'link'; link: ControlLink }

export interface ControlState {
  link: ControlLink
  chars: ControlEntry[]
  /** Characters that left while the page was open, newest last. */
  departed: { name: string; at: number }[]
  /** Server clock minus this device's, in ms. */
  skew: number
}

export const EMPTY_CONTROL: ControlState = { link: 'connecting', chars: [], departed: [], skew: 0 }

const MAX_DEPARTED = 10
const byName = (a: ControlEntry, b: ControlEntry): number => a.name.localeCompare(b.name) || a.conn.localeCompare(b.conn)

/** Fold one server message in. Cards stay in name order so they never jump about. */
export function controlReducer(s: ControlState, m: ControlMessage, now = Date.now()): ControlState {
  switch (m.type) {
    case 'link':
      return s.link === m.link ? s : { ...s, link: m.link }
    case 'snapshot': {
      // Whoever was here before a dropped link and isn't any more has left.
      const here = new Set(m.entries.map(e => e.conn))
      const gone = s.chars.filter(c => !here.has(c.conn)).map(c => ({ name: c.name, at: now }))
      return {
        link: 'live',
        chars: [...m.entries].sort(byName),
        departed: [...s.departed, ...gone].slice(-MAX_DEPARTED),
        skew: m.serverNow === undefined ? s.skew : m.serverNow - now,
      }
    }
    case 'update':
      return { ...s, chars: [...s.chars.filter(c => c.conn !== m.entry.conn), m.entry].sort(byName) }
    case 'remove': {
      const c = s.chars.find(x => x.conn === m.conn)
      if (!c) return s
      return {
        ...s,
        chars: s.chars.filter(x => x !== c),
        departed: [...s.departed, { name: c.name, at: now }].slice(-MAX_DEPARTED),
      }
    }
  }
}

/** How long a warning keeps a character flagged when nothing else settles it. */
export const ATTENTION_MS = 15 * 60_000

/**
 * What this character needs the player for, or null. Death counts for as long as it
 * lasts; the rest is the newest warning that is still true.
 */
export function attention(c: ControlEntry, now: number): ControlEvent | null {
  if (c.dead) {
    const died = [...c.events].reverse().find(e => e.kind === 'death')
    return { at: died?.at ?? c.updatedAt, level: 'urgent', kind: 'death', text: 'Died.' }
  }
  for (const e of [...c.events].reverse()) {
    if (now - e.at > ATTENTION_MS) break
    if (e.level === 'info' || e.kind === 'death') continue
    if (e.kind === 'idle' && c.mode !== 'idle') continue // running again, or being played
    if (e.kind === 't2-idle' && c.t2 && c.t2.since > e.at) continue // t2 found more to do
    return e
  }
  return null
}

export interface FeedEvent extends ControlEvent {
  name: string
  key: string
}

/** Every character's events in one list, newest first, departures included. */
export function eventFeed(s: ControlState, limit = 12): FeedEvent[] {
  const live = new Set(s.chars.map(c => c.name))
  const all: FeedEvent[] = s.chars.flatMap(c => c.events.map((e, i) => ({ ...e, name: c.name, key: `${c.conn}:${e.at}:${e.kind}:${i}` })))
  // A session that only changed hands (signed in on another device) comes straight back.
  for (const d of s.departed) {
    if (live.has(d.name)) continue
    // Stamped by this device's clock; everything else is the server's.
    all.push({ at: d.at + s.skew, level: 'warn', kind: 'left', text: 'Went offline.', name: d.name, key: `left:${d.name}:${d.at}` })
  }
  return all.sort((a, b) => b.at - a.at).slice(0, limit)
}

const MIND_LOCK = 34
/** Close enough to a mind lock to glow. */
export const isClimbing = (mind: number): boolean => mind >= 26 && mind < MIND_LOCK
export const isLocked = (mind: number): boolean => mind >= MIND_LOCK

export const MODE_LABEL: Record<ControlMode, string> = { scripted: 'Scripted', hand: 'By hand', idle: 'Idle' }

/** "2 scripted · 1 by hand" */
export function modeSummary(chars: ControlEntry[]): string {
  const n = (m: ControlMode) => chars.filter(c => c.mode === m).length
  return (['scripted', 'hand', 'idle'] as const)
    .filter(m => n(m) > 0)
    .map(m => `${n(m)} ${MODE_LABEL[m].toLowerCase()}`)
    .join(' · ')
}

/** What to say under "Doing now": the script's work, or why there isn't any. */
export function doingNow(c: ControlEntry): { text: string; detail: string; since: number | null } {
  if (c.dead) return { text: 'Dead', detail: '', since: null }
  if (c.activity) return c.activity
  return { text: c.mode === 'hand' ? 'Being played by hand' : 'Nothing running', detail: '', since: null }
}

/** "12s", "4 min", "2 h 05 min" — never negative, whatever the clocks say. */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const min = Math.floor(s / 60)
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}

/** A room title as two lines: "The Crossing, Town Square" → the room, then its area. */
export function roomParts(name: string): { room: string; area: string } {
  const bare = name.replace(/^\[(.*)\]$/s, '$1').trim()
  const cut = bare.indexOf(', ')
  return cut === -1 ? { room: bare, area: '' } : { room: bare.slice(cut + 2), area: bare.slice(0, cut) }
}
