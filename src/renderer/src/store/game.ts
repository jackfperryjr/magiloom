import { atom } from 'jotai'
import type { StreamId } from '../lib/sge-parser'
import { resetTimeCalibration } from '../lib/elanthianTime'
import { DEPART_RE } from '../lib/artKeys'
import { CLEAR } from '../lib/weather'
import { clearInventoryAtom } from './inventory'
import {
  vitalsAtom,
  vitalsSeenAtom,
  bodyInjuriesAtom,
  patientBodyAtom,
  bodySubjectAtom,
  handsAtom,
  indicatorsAtom,
  presenceModeAtom,
  selfNameAtom,
  aiAvatarsAtom,
  profilesAtom,
  departTypedAtAtom,
  activeSpellAtom,
  activeSpellsAtom,
  wealthAtom,
} from './character'
import {
  roomAtom,
  inventoryLinesAtom,
  weatherAtom,
  serverWeatherSeenAtom,
  weatherRegionAtom,
  skyCorrectionAtom,
  moonCorrectionsAtom,
} from './world'
import { roundtimeAtom, castTimeAtom, combatHeatRawAtom, strikeFlashAtom } from './combat'
import { emptyExp, expAtom } from './exp'
import {
  outputLinesAtom,
  expLinesAtom,
  combatLinesAtom,
  atmoLinesAtom,
  convLinesAtom,
  thoughtLinesAtom,
  deathsAtom,
  logonLinesAtom,
  appendMain,
  mkLine,
  resetOutput,
} from './output'
import { resetCaptures } from './dispatch'
import { setPendingLookTarget } from './dispatch/look'
import { noteTypedExp } from './dispatch/exp'
import { noteWeatherAsked } from './dispatch/sky'
import { holdingsCommand } from './dispatch/holdings'
import { cancelSilentInfo } from './dispatch/wealth'
import { lichScriptsAtom, noteTypedLichList } from './dispatch/lichList'
import { clearGameMove } from './dispatch/movement'

export type { StreamId }

// The game store's front door. Domain state lives in its own modules (session,
// character, world, combat, exp), the output buffers in ./output, and the event
// dispatcher with its multi-line captures in ./dispatch. Everything stays
// importable from here; this file keeps what spans them: the command echo and
// the session reset.
export * from './session'
export * from './character'
export * from './world'
export * from './combat'
export * from './exp'
export {
  type OutputLine,
  type LogonEntry,
  extractSpeaker,
  setOutputBufferSize,
  outputLinesAtom,
  appendDisconnectNoticeAtom,
  lastDropAtom,
  expLinesAtom,
  combatLinesAtom,
  atmoLinesAtom,
  convLinesAtom,
  thoughtLinesAtom,
  deathsAtom,
  logonLinesAtom,
  appendLogonAtom,
  appendScriptOutputAtom,
  appendSystemLineAtom,
} from './output'
export { dispatchGameEventAtom } from './dispatch'
export { currentGameMove, clearGameMove } from './dispatch/movement'
export { setGagSubRules, type TextRule } from './dispatch/gags'
export { beginTouchCaptureAtom } from './dispatch/touch'
export {
  verbRawAtom,
  verbsAtom,
  verbsWithInfoAtom,
  beginVerbCapture,
  endVerbCapture,
  verbInfoAtom,
  beginVerbInfoCapture,
  type VerbInfoEntry,
} from './dispatch/verbs'
export { beginProfileCaptureAtom, endProfileCaptureAtom } from './dispatch/profile'
export { beginSilentInfoAtom } from './dispatch/wealth'
export { beginSilentSkySeedAtom, endSilentSkySeedAtom } from './dispatch/sky'
export { beginSilentExpAtom } from './dispatch/exp'
export { lichScriptsAtom, beginLichListAtom } from './dispatch/lichList'

// ── Echo ──────────────────────────────────────────────────────────────────────
export const echoCommandAtom = atom(null, (get, set, command: string) => {
  const preset = command.startsWith(';') || command.startsWith('.') ? 'echo-script' : 'echo'
  const line = mkLine(command, [{ preset }], 'main')
  set(outputLinesAtom, appendMain(get(outputLinesAtom), line))
  // Remember who a "look <name>" targeted so a themed reply that carries no name
  // in its text (haze cosmetics) can still be keyed to a portrait. Consumed and
  // cleared when the LOOK block flushes.
  const lookAt = command.trim().match(/^(?:look|l)(?:\s+at)?\s+([A-Za-z][\w'-]*)$/i)
  if (lookAt) {
    const w = lookAt[1]!.toLowerCase()
    setPendingLookTarget(w.charAt(0).toUpperCase() + w.slice(1))
  }
  // Pre-open the exp batch on the command itself, not the first matching report
  // line — a report with zero active skills never matches at all, so waiting
  // for a match to start the batch meant it could never close (never clearing).
  if (command.trim().toLowerCase() === 'exp') noteTypedExp()
  if (DEPART_RE.test(command)) set(departTypedAtAtom, Date.now())
  if (/^\s*wea(?:t(?:h(?:e(?:r)?)?)?)?\s*$/i.test(command)) noteWeatherAsked()
  // A typed VAULT FAMILY says which vault the next vault sheet is.
  holdingsCommand(command)
  // Same for INFO / WEALTH: the player asked to see it. ("wea" alone is WEATHER.)
  if (/^(?:inf|info|weal|wealt|wealth)$/i.test(command.trim())) cancelSilentInfo()
  // A hand-typed `;list` refreshes the Scripts panel too — read the reply, but
  // leave it on screen: the player asked to see it.
  if (/^;\s*(?:l|la|list)(?:\s+all)?$/i.test(command.trim())) noteTypedLichList()
})

// ── Session reset ───────────────────────────────────────────────────────────
// Wipe all per-character live state so switching characters (or reconnecting as
// a different one) starts clean instead of inheriting the previous character's
// panels, room, vitals, profile summary, etc. Account/global state (avatars from
// settings, function keys, highlights, connection status) is intentionally left
// alone. Called from GameLayout whenever the active character changes.
export const resetSessionAtom = atom(null, (_get, set) => {
  set(outputLinesAtom, [])
  set(expLinesAtom, [])
  set(combatLinesAtom, [])
  set(atmoLinesAtom, [])
  set(convLinesAtom, [])
  set(thoughtLinesAtom, [])
  set(deathsAtom, [])
  set(logonLinesAtom, [])
  set(inventoryLinesAtom, [])
  set(clearInventoryAtom)
  set(roomAtom, { name: '', uid: '', description: '', exits: [], objs: '', players: [], playerNames: [] })
  set(vitalsAtom, {
    health: { value: 100, max: 100 },
    mana: { value: 100, max: 100 },
    stamina: { value: 100, max: 100 },
    spirit: { value: 100, max: 100 },
  })
  set(vitalsSeenAtom, false)
  set(handsAtom, { left: '', right: '' })
  set(bodyInjuriesAtom, {})
  set(patientBodyAtom, null)
  set(bodySubjectAtom, 'character')
  set(indicatorsAtom, {})
  // A new session restarts the rank count and the clock with it.
  set(expAtom, emptyExp())
  set(activeSpellAtom, '')
  set(activeSpellsAtom, [])
  set(roundtimeAtom, 0)
  set(castTimeAtom, 0)
  set(wealthAtom, null)
  set(combatHeatRawAtom, { level: 0, at: 0 })
  set(strikeFlashAtom, { level: 0, seq: 0 })
  set(weatherAtom, CLEAR)
  set(serverWeatherSeenAtom, false)
  set(weatherRegionAtom, 'standard')
  // The clock and moon corrections are learned per world, not per character, and the
  // model is right without them — but a fresh session re-derives them from scratch.
  set(skyCorrectionAtom, 0)
  set(moonCorrectionsAtom, {})
  resetTimeCalibration()
  set(profilesAtom, {})
  set(selfNameAtom, '')
  // Note: serverAvatarsAtom is NOT reset — it's a name-keyed cache of shared
  // (bucket) images, account-global like `avatars`, and useEnsureAvatars only
  // requests each name once per session. Clearing it here emptied the cache
  // without clearing that request set, so a character seen before the switch
  // was never re-fetched and fell back to a letter avatar — most visible in the
  // web client, whose local `avatars` bucket is empty so every image is shared.
  set(aiAvatarsAtom, {})
  set(presenceModeAtom, 'online')
  set(lichScriptsAtom, [])
  // Note: verbRawAtom / verbInfoAtom are game-global (same for every character)
  // and cached in settings, so they are deliberately NOT reset here.

  // Module-level capture/batch flags — clear any in-flight silent fetch so it
  // can't bleed into or suppress the new character's output. (This also marks the
  // vitals above as a placeholder again: the next health push is a baseline.)
  resetOutput()
  resetCaptures()
  clearGameMove()
})
