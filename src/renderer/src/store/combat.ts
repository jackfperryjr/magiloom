import { atom } from 'jotai'
import type { Getter, Setter } from 'jotai'

// Roundtime and cast timers, the clock tick, and the two combat flashes (being hit,
// landing a hit). Split out of store/game.ts; re-exported from there.

// ── Timers ────────────────────────────────────────────────────────────────────
// Both are LOCAL epoch-ms: DR sends server epochs, converted through _serverClock
// on arrival so every consumer can compare against Date.now() directly.
export const roundtimeAtom        = atom<number>(0)  // epoch-ms end time of current RT
export const castTimeAtom         = atom<number>(0)  // epoch-ms when the prepared spell is ready (0 = unknown/none)

export const tickAtom             = atom<number>(0)  // Updated every second for countdowns
export const roundtimeSecondsAtom = atom(get => {
  get(tickAtom)  // Depend on tick to re-evaluate every second
  return Math.max(0, Math.ceil((get(roundtimeAtom) - Date.now()) / 1000))
})

// ── Combat "heat" ───────────────────────────────────────────────────────────────
// A 0→1 intensity driving the red edge-vignette in AmbientOverlay. It is a HIT
// flash, not a combat-state light: the only thing that raises it is losing health
// (see the 'vitals' case), so the panel stays clean while you're swinging and
// flares only when something lands on you. Trading blows lands hits often enough
// that the flashes run together on their own — which is the point — but a fight
// you're winning cleanly never lights up.
//
// Stored as the raw {level, at} of the last flash; the derived combatHeatAtom
// decays it exponentially against the clock.
export const combatHeatRawAtom = atom<{ level: number; at: number }>({ level: 0, at: 0 })
const HEAT_TAU_MS = 700    // e-folding time of the decay (~2s from a full flash to dark)
export const combatHeatAtom = atom(get => {
  get(tickAtom)            // re-evaluate every second while it decays
  const { level, at } = get(combatHeatRawAtom)
  if (level <= 0) return 0
  const decayed = level * Math.exp(-(Date.now() - at) / HEAT_TAU_MS)
  return decayed < 0.02 ? 0 : Math.min(1, decayed)
})

// Add `amount` to the current (decayed) heat and re-anchor it to now. Reads through
// the derived level so repeated bumps accumulate from where the decay left off
// rather than snapping to the raw stored value.
export function bumpHeat(get: Getter, set: Setter, amount: number): void {
  const { level, at } = get(combatHeatRawAtom)
  const current = level <= 0 ? 0 : level * Math.exp(-(Date.now() - at) / HEAT_TAU_MS)
  set(combatHeatRawAtom, { level: Math.min(1, Math.max(current, 0) + amount), at: Date.now() })
}

// ── The other half: a flash when YOU land one ───────────────────────────────────
// The heat above answers "am I being hurt", which is not the same question as "am I
// in a fight" — a fight you're winning cleanly leaves the panel dark. This is the
// amber counterpart, raised by lib/combatStrike off DR's own-attack marker on the
// combat stream, and it deliberately peaks lower than the red (0.75 against 1.0), on
// a shallower vignette, so the two never read as the same event.
//
// Unlike the heat this is NOT a decaying level. At a realistic hit rate it fires most
// rounds, so it has to be a discrete pulse of a fixed shape rather than something
// that accumulates — and a level sampled by the 1 s tickAtom would hold at full
// brightness for up to a second before stepping down, which is a plateau, not a
// flash. So the store publishes only "a hit of this size just landed", `seq` making
// each one distinct even when two identical blows land back to back, and the
// animation in AmbientOverlay owns the timing.
export const strikeFlashAtom = atom<{ level: number; seq: number }>({ level: 0, seq: 0 })
