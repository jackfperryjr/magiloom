import { atom } from 'jotai'
import type { VitalField } from '../lib/sge-parser'
import { injuryModeCommand, DEFAULT_INJURY_MODE, type Injuries } from '../lib/injuries'
import { DEFAULT_APPEARANCE, type CharAppearance } from '../lib/charSettings'
import type { AvatarCrop } from '../lib/avatar'
import type { ActiveSpell } from '../lib/activeSpells'
import type { WealthReport } from '../lib/wealth'
import { connectionStatusAtom } from './session'

// The logged-in character and the people around them: vitals, body, hands,
// indicators, appearance, presence, avatars, profiles, spells and wealth. Split out
// of store/game.ts (the game-event dispatcher there writes these); re-exported
// from there.

// ── Vitals ────────────────────────────────────────────────────────────────────
export interface VitalState {
  value: number
  max: number
}

export const vitalsAtom = atom<Record<VitalField, VitalState>>({
  health: { value: 100, max: 100 },
  mana: { value: 100, max: 100 },
  stamina: { value: 100, max: 100 },
  spirit: { value: 100, max: 100 },
})

// The same fact for the UI: the HUD keeps its bars up after a disconnect, but only if
// they ever showed a real reading — a window that never connected has nothing to keep.
export const vitalsSeenAtom = atom(false)

// ── Body injuries ───────────────────────────────────────────────────────────
// The logged-in character's wounds/scars per body location, fed by DR's
// `<dialogData id='injuries'>` snapshots (see lib/injuries.ts). Always reflects
// the current character; drives the Body panel's default "Character" view.
export const bodyInjuriesAtom = atom<Injuries>({})

// A perceived patient's body (empath "Patient" view). Empaths can perceive
// another player's health; that data has no dialogData feed we can rely on, so
// this is populated best-effort / for preview (a sample or a future PERCEIVE
// parse) and keyed by the patient's name. `null` = no patient loaded.
export interface PatientBody {
  name: string
  injuries: Injuries
}
export const patientBodyAtom = atom<PatientBody | null>(null)

// Which body the Body panel/overlay is showing. Shared so the panel and its
// pop-out overlay stay on the same subject. 'patient' is the empath view.
export type BodySubject = 'character' | 'patient'
export const bodySubjectAtom = atom<BodySubject>('character')

// Which injury view the game is reporting (see INJURY_MODE_LABEL). The window
// only ever shows one layer at a time, so switching this re-requests the feed —
// it's a live query, not a display filter. Seeded from settings on load and
// written through on change; also re-sent on connect (see useGameConnection).
export const injuryModeAtom = atom<number>(DEFAULT_INJURY_MODE)

// True between asking for a view and the game answering. Without it an empty
// figure would read as "Unharmed" during the round trip, which is a lie.
export const injuryPendingAtom = atom<boolean>(false)
let _injuryPendingTimer = 0

export const setInjuryModeAtom = atom(null, (get, set, mode: number) => {
  if (mode === get(injuryModeAtom)) return
  set(injuryModeAtom, mode)
  void window.dr?.settings?.patch?.({ injuryMode: mode })
  // The previous view's snapshot describes a different layer/kind, so drop it
  // rather than show stale wounds under the new heading until the reply lands.
  set(bodyInjuriesAtom, {})
  if (get(connectionStatusAtom) !== 'connected') return
  void window.dr.game.send(injuryModeCommand(mode))
  set(injuryPendingAtom, true)
  // Give up waiting eventually: with nothing to report the game sends nothing,
  // and an empty view is then the honest answer.
  window.clearTimeout(_injuryPendingTimer)
  _injuryPendingTimer = window.setTimeout(() => set(injuryPendingAtom, false), 3000)
})

// Render the figure as a text list instead (accessibility, and small panels).
export const bodyTextModeAtom = atom<boolean>(false)
export const setBodyTextModeAtom = atom(null, (_get, set, on: boolean) => {
  set(bodyTextModeAtom, on)
  void window.dr?.settings?.patch?.({ bodyTextMode: on })
})

// Whose body an injuries window describes. The plain `injuries` window is the
// logged-in character (→ null); DR also pushes windows about other people, whose
// id carries a suffix ("injuriesMelete") and whose title usually names them
// ("Melete's Injuries"). Prefer the title — it's the human-readable one — and fall
// back to the id suffix. Returns null for our own window.
export function injuryDialogSubject(dialogId: string, title = ''): string | null {
  const suffix = dialogId
    .trim()
    .replace(/^injuries/i, '')
    .replace(/[^A-Za-z]/g, '')
  if (!suffix) return null
  const fromTitle = title.match(/([A-Z][a-z]+)(?:'s)?\s+injur/i)?.[1]
  const name = fromTitle || suffix
  return name.charAt(0).toUpperCase() + name.slice(1)
}

// ── Hands ────────────────────────────────────────────────────────────────────
// '' means the hand is empty — see handContent().
export const handsAtom = atom<{ left: string; right: string }>({ left: '', right: '' })

/** What the game reports for a hand, with its "Empty" placeholder reduced to ''. */
export const handContent = (text: string): string => {
  const trimmed = text.trim()
  return /^empty$/i.test(trimmed) ? '' : trimmed
}

// ── Indicators ────────────────────────────────────────────────────────────────
export const indicatorsAtom = atom<Record<string, boolean>>({})

// ── Appearance (theme / font / density) ───────────────────────────────────────
// The character's applied appearance, mirrored here so the character bar's
// light/dark toggle and the Settings modal are looking at the same value. The
// FILE (settings.json, per character) stays the source of truth — this is the
// live copy, written wherever an appearance is applied.
export const appearanceAtom = atom<CharAppearance>(DEFAULT_APPEARANCE)

// ── Presence (avatar status; shared so notifications can honor Do Not Disturb) ──
export type PresenceMode = 'online' | 'idle' | 'dnd'
export const presenceModeAtom = atom<PresenceMode>('online')
// Auto-idle flag (no keyboard/pointer activity for a while). Driven by the single
// useAutoIdle instance in the character bar and read by both the avatar status dot
// and Loomy's idle lantern-raise, so the two stay in lockstep.
export const autoIdleAtom = atom(false)

// ── Avatars ─────────────────────────────────────────────────────────────────
// Local self-uploads, keyed by lowercased character name (mirrors settings.json
// `avatars`). Shared so the character bar and the conversation panel resolve
// from one source. selfNameAtom is the logged-in character, so "You" speech
// resolves to their avatar. See lib/avatar.ts for the resolution precedence.
export const avatarsAtom = atom<Record<string, string>>({})
export const selfNameAtom = atom<string>('')

// Per-character crop (pan/zoom) for the avatar circle. The stored image is the
// full original; this positions the circular window over it. Keyed by lowercased
// character name, mirrors settings.avatarCrops. See lib/avatar.ts AvatarCrop.
export const avatarCropsAtom = atom<Record<string, AvatarCrop>>({})

// Server-backed custom avatars fetched by name (data URLs), keyed by lowercased
// name. A `null` value is a negative cache: "no custom image, use the identicon."
// Undefined means "not fetched yet". Populated by useEnsureAvatars.
export const serverAvatarsAtom = atom<Record<string, string | null>>({})

// AI-generated LOOK portraits (data URLs), keyed by lowercased character name.
// `null` = generation attempted and unavailable. Ranks below a real bucket image
// (see LookCard) so an uploaded/shared avatar always overrides the generated one.
export const aiAvatarsAtom = atom<Record<string, string | null>>({})

// ── Profile (PROFILE <name> summary shown in the character menu) ────────────────
export interface ProfileInfo {
  name?: string
  guild?: string // PROFILE's Guild (or Profession) line, when it has one
  spouse?: string
  roleplay?: string
  pvp?: string
}
// Parsed PROFILE summaries, keyed by lowercased character name (self + others
// viewed from the conversation panel).
export const profilesAtom = atom<Record<string, ProfileInfo>>({})

// The logged-in character's guild, read off the INFO header line ("Name: …  Race: …
// Guild: Bard"). The Wealth panel's silent INFO refresh fills it every session. Drives
// the crest in the character menu.
export const selfGuildAtom = atom<string | null>(null)

// When the player last typed DEPART (ms), so the card shown on coming back to life
// can tell a depart from a resurrection. See components/game/DeathCard.
export const departTypedAtAtom = atom<number>(0)

// ── Active spell (the currently PREPARED spell, from the <spell> tag) ───────────
export const activeSpellAtom = atom<string>('')

// ── Active spells (buffs currently in effect, with remaining duration) ──────────
// DR pushes these on its `percWindow` as bare lines "Spell Name  (N roisaen)"
// (roisaen = DR time unit; thief khri included) — plus singular, Fading, and
// untimed shapes, see lib/activeSpells.ts — refreshed after a <clearStream id='percWindow'/> or
// inline after a cast. Each emission is the COMPLETE list, so a contiguous run
// replaces the panel wholesale (mirrors the exp-batch pattern). The lines are
// suppressed from the main output — they're panel-only, like atmo/combat.
// One roisaen ≈ one real minute, so `expires` (epoch-ms, stamped when the snapshot
// commits) lets the panel run a live mm:ss countdown between game resends instead
// of showing a frozen whole-minute value.
export const ROISAEN_MS = 60_000
export type { ActiveSpell }
export const activeSpellsAtom = atom<ActiveSpell[]>([])

// ── Wealth (coins, debt, active purchases) ──────────────────────────────────────
// Read from the game's own report text — WEALTH prints the coins, INFO prints the
// coins plus Debt and active purchases (see lib/wealth.ts). Whoever sends either
// (the player, a Lich script, or the Wealth panel's silent refresh), the panel
// updates. `at` is when the last report landed.
export const wealthAtom = atom<(WealthReport & { at: number }) | null>(null)
