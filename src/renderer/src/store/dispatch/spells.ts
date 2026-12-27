import type { Setter } from 'jotai'
import { parseActiveSpellLine, type ActiveSpell } from '../../lib/activeSpells'
import { ROISAEN_MS, activeSpellsAtom } from '../character'

// The active-spell list ("Name (N roisaen)" and kin), read off main as a snapshot
// and committed whole on the prompt that ends it.

// Accumulates the current snapshot; null = not mid-snapshot. Committed on the
// next prompt. A percClear opens an empty batch so a fully-expired list clears.
let _spellBatch: ActiveSpell[] | null = null

/**
 * Accumulate into the current snapshot and suppress from main — the list shows
 * only in the Spells panel. True = swallowed.
 */
export function spellLine(text: string): boolean {
  const spell = parseActiveSpellLine(text, _spellBatch !== null)
  if (!spell) return false
  if (_spellBatch === null) _spellBatch = []
  // Dedupe by name: with Lich running the same buff list can arrive twice
  // in one snapshot (DR's native percWindow + Lich's re-emission), which
  // otherwise doubled every row. Keep one entry per spell, latest value.
  const existing = _spellBatch.find(s => s.name === spell.name)
  if (existing) Object.assign(existing, spell)
  else _spellBatch.push(spell)
  return true
}

/**
 * A fresh active-spell snapshot is starting (percClear). Open an empty batch so
 * that if NO spell lines follow (all buffs expired), the prompt commits an
 * empty list and the panel clears.
 */
export function openSpellBatch(): void {
  _spellBatch = []
}

/**
 * Commit any accumulated snapshot (a contiguous run of "Name (N roisaen)" lines,
 * or an empty batch from a percClear with no spells left) as the complete new list.
 */
export function spellsPrompt(set: Setter): void {
  if (_spellBatch === null) return
  // Stamp each buff's real-time expiry from its roisaen count so the panel
  // can count down live (see ROISAEN_MS) until the next game resend.
  const committedAt = Date.now()
  set(
    activeSpellsAtom,
    _spellBatch.map(s => ({ ...s, expires: committedAt + s.roisaen * ROISAEN_MS })),
  )
  _spellBatch = null
}

export function resetSpells(): void {
  _spellBatch = null
}
