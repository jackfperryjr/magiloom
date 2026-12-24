import { atom } from 'jotai'
import { fractionalRank } from '../lib/exp-parser'

// Experience: the skills table, rested exp, and the session baselines that "ranks
// gained" is measured from. Split out of store/game.ts; re-exported from there.

// ── Experience ────────────────────────────────────────────────────────────────
export interface ExpSkill {
  name: string
  rank: number
  pct: number
  mind: string
  mindWord?: string
}
/**
 * Rested experience, in seconds. `stored` is the whole bank, `usable` what is
 * left of this cycle's slice of it, `refresh` how long until the next cycle.
 * Absent for characters DR never reports it for (free accounts, empty bank).
 */
export interface RestedExp {
  stored: number
  usable: number
  refresh: number
}
export interface ExpState {
  skills: ExpSkill[]
  tdps: number
  favors: number
  rested?: RestedExp
  circle: number
  /** "Overall state of mind: X" from the report — the character's aggregate mindstate. */
  overallMind: string
  /** Raw `exp sleep` notice; empty means awake. See sleepState() for the reading. */
  sleep: string
  /** When this session's rank counting started, for the elapsed-time figure. */
  sessionStart: number
  /**
   * Fractional ranks (rank + pct/100) per skill, as first seen this session.
   * Subtracting these from the current figures is what "ranks gained" means —
   * DR reports no such total, so it only exists if we remember where we started.
   */
  baselines: Record<string, number>
}
export const emptyExp = (): ExpState => ({
  skills: [],
  tdps: 0,
  favors: 0,
  circle: 0,
  overallMind: '',
  sleep: '',
  sessionStart: Date.now(),
  baselines: {},
})
export const expAtom = atom<ExpState>(emptyExp())

/** Fold a skill's starting position into the baselines, first sighting only. */
export function withBaseline(baselines: Record<string, number>, s: ExpSkill): Record<string, number> {
  return baselines[s.name] === undefined ? { ...baselines, [s.name]: fractionalRank(s) } : baselines
}

// Resets one skill's field experience to cleared, preserving its known capacity
// (e.g. "340/900" -> "0/900"). Used both when an EXP report omits a decayed
// skill and when a mass drain wipes every skill at once.
//
// Only the pool is emptied. `pct` — progress toward the next rank — is left alone:
// a skill doesn't lose rank progress when its field experience drains, and zeroing
// it here made the session's "ranks gained" forget whatever the skill had earned.
export function clearSkillExp(s: ExpSkill): ExpSkill {
  const cap = s.mind.split('/')[1]
  return { ...s, mind: cap ? `0/${cap}` : '', mindWord: 'clear' }
}

// Two events drain ALL field experience at once without pushing per-skill
// component updates, so the panel would otherwise keep showing stale exp until
// the next full EXP report:
//   1. the log-on system's mass absorption a few seconds after login, and
//   2. the player-initiated "boost" drain.
// Match only the invariant phrasing — the "hours built up" count in #1 varies
// per account.
export const EXP_DRAIN_RE = /Log-on system converted|drained your field experience/i
