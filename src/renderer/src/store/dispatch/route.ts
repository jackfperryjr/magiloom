import type { Getter, Setter } from 'jotai'
import type { GameEvent } from '../../lib/sge-parser'
import { isAtmospheric } from '../../lib/atmospherics'
import { strikeIntensity } from '../../lib/combatStrike'
import { handsAtom, handContent } from '../character'
import { inventoryLinesAtom } from '../world'
import { strikeFlashAtom } from '../combat'
import {
  type OutputLine,
  outputLinesAtom,
  expLinesAtom,
  combatLinesAtom,
  atmoLinesAtom,
  convLinesAtom,
  thoughtLinesAtom,
  deathsAtom,
  logonLinesAtom,
  appendMain,
  appendDedup,
  appendMainDedup,
  mkLine,
  nextLineId,
  markOutputDirty,
  extractSpeaker,
} from '../output'
import { silentExpLine, expReportLine } from './exp'

// Where a line of game text ends up: the main output or one of the side panels.
// Runs after every capture has had its chance to claim the line.

type TextEvent = Extract<GameEvent, { type: 'text' }>

// DR's "* …" adventure broadcasts announcing players coming online / going offline.
// These always arrive as a single "* NAME …" MAIN-stream line, so the caller gates on
// that leading "*" before testing these patterns — that lets the wording matches stay
// loose (adventures, shadows, home, arrival/departure) without misfiring on ordinary
// chat. (A `pushStream id="logons"` tag very occasionally wraps a logon — seen in the
// Lich logs — but it's rare, and the wording match catches those too.)
//
// Patterns below were verified against ~12k real "* …" broadcasts in the Lich logs;
// the broad tokens (join/arrives/arrival for on, depart*/leaves/home for off) cover
// the many flavor variants a single hub throws off. Highlights:
// Arrivals — "… joins the adventure." (also joined/join, "…into the adventure",
//   "…with little fanfare", "…after escaping another!"), "NAME arrives, <flavor>."
//   ("…hands clasped in near perpetual prayer.", "…an air of celebration"), reconnect/
//   wake broadcasts ("waking from a long catnap, NAME once again prowls the lands.",
//   "comes out from within the shadows with renewed vigor.", "snuck out of the shadow
//   he was hiding in.", "just woke up from a nap, ready to join the adventure once
//   again.", "has woken up in search of new ale!", "just limped in for another
//   adventure.", "wanders in from exploring.", "returns from trailblazing."), and
//   horn/bell/whistle arrivals ("…heralds the arrival of NAME.", "…NAME's arrival to
//   the adventure.", "plaintive bell-tolls … harbinger NAME arrival.").
// Departures — "retires from the adventure for now." / "retires from the lands to
//   enjoy a nice long catnap." / "retires to the shadows." / "returns home from a hard
//   day…" / "returned home to work on a new tune." / "heads home…" / "heads off toward
//   home." / "has disconnected." / "wanders off, muttering …" / "wandered into another
//   adventure." / "fades swiftly into the shadows." / "(quietly) departs (from) the
//   adventure …" / "…announces/signals the departure of NAME." / "found a shadow to
//   hide out in." / "went home to take a nap." / "crawled home, seeking rest…" / "sets
//   off into the wilds." / "leaves, looking for more excitement." / "limped away from
//   the adventure for now." / "sauntered off-duty to get some rest." / "back to her
//   woodland grove." Death broadcasts ("struck down", etc.) are caught earlier by
//   DEATH_RE, so they never reach these patterns. Resurrection ("arises from the ashes
//   of death") and creature spawn/despawn flavor deliberately stay in main output.
const LOGON_RE =
  /\bjoin(?:s|ed)? the adventure\b|\binto the adventure\b|\bhas reconnected\b|\bhas logged (?:on|in)\b|\bwaking from a long catnap\b|\bwok(?:e|en) up\b|\bcomes out from within the shadows with renewed vigor\b|\bsnuck out of the shadow\b|\breturns from trailblazing\b|\blimped in\b|\bwanders in\b|\barrives\b|\barrival\b/i
const LOGOFF_RE =
  /\bretires (?:from the (?:adventure|lands)|to the shadows)\b|\breturn(?:s|ed) home\b|\bheads (?:off toward )?home\b|\bwanders off, muttering\b|\bwandered into another adventure\b|\bsaunters off, muttering prayers\b|\bfades swiftly into the shadows\b|\bdeparts? (?:from )?the adventure\b|\bdeparture\b|\bhas disconnected\b|\bfound a shadow to hide out in\b|\bhas logged o(?:ff|ut)\b|\bhas gone link-?dead\b|\bwent home to take a nap\b|\bcrawled home\b|\bsets off into the wilds\b|\bleaves, looking for more excitement\b|\bhas left to contemplate the life of a\b|\blimped away\b|\bsauntered off-duty\b|\bback to (?:his|her|their) woodland grove\b/i

// DR's server-wide death broadcast reads "* NAME was just struck
// down at LOCATION!" — the "just" (and other death verbs) must not
// break the match, or the death never reaches the Deaths panel. The
// verb phrases follow the official templates on Elanthipedia's
// "Character Death Messaging" page (struck down / disintegrated /
// cremated / burned alive / turned into an ice statue / crystallized /
// starved to death / purged by the Hounds of Rutilor / lost to the
// Plane of Exile / smote by / fed …self to Maelshyve). Note "entered
// the Void" is NOT a death; the present-tense "disintegrates into
// nothingness" is a creature despawn — both intentionally excluded.
const DEATH_RE =
  /\*\s+.+?\s+(?:was (?:just )?(?:struck down|slain|killed|vanquished|destroyed|cremated|burned alive|turned into an ice statue)|has been crystallized|(?:just )?disintegrated|starved to death|was purged by the hounds|was lost to the plane|was smote by|fed (?:him|her|them)self to maelshyve|died|perished|succumbed|fell lifeless)\b|you have died|you are dead/i

/** Route to stream-specific atoms. */
export function routeLine(get: Getter, set: Setter, event: TextEvent, line: OutputLine): void {
  switch (event.stream) {
    case 'exp':
      // Exp text lines go to expLinesAtom; actual skill data comes via expSkill events
      set(expLinesAtom, [...get(expLinesAtom).slice(-499), line])
      break
    case 'inv': {
      const t = event.text
      if (t === '__clear_inv__') {
        set(inventoryLinesAtom, [])
      } else {
        set(inventoryLinesAtom, [...get(inventoryLinesAtom).slice(-299), t])
      }
      break
    }
    case 'lich':
      // Lich script output — show inline in the main game panel (styled like a
      // script echo) now that the separate Lich log side panel is gone.
      set(outputLinesAtom, appendMain(get(outputLinesAtom), mkLine(event.text, [{ preset: 'echo-script' }], 'main')))
      break
    case 'combat': {
      // Combat lives only in the Combat panel — don't echo to main output.
      //
      // This still does NOT touch the red heat vignette: combat-tagged text is a
      // poor proxy for DANGER (DR routes plenty of it here during the login
      // burst, and every swing you land is a line too). Only losing health
      // flashes red — see the 'vitals' case. What it does drive is the amber
      // strike flash, which asks the opposite question, and which is safe to key
      // off text precisely because strikeIntensity requires the shape of a blow
      // you landed rather than merely a line on this stream.
      const strike = strikeIntensity(event.text)
      if (strike > 0) set(strikeFlashAtom, { level: strike, seq: get(strikeFlashAtom).seq + 1 })
      set(combatLinesAtom, [...get(combatLinesAtom).slice(-499), line])
      break
    }
    case 'atmo':
      set(atmoLinesAtom, [...get(atmoLinesAtom).slice(-199), line])
      // Don't echo atmo to main output — it clutters it
      break
    case 'speech': {
      // DR tags speech with a preset most of the time, but not always — a
      // `talk`/`whispers`/`conversation` push is itself the statement that this
      // line is somebody talking, so the quote is enough. Requiring a preset
      // here dropped every untagged say straight back into main output.
      const isScript = /^\S+:\s/.test(line.text) || /\.lic\b/.test(line.text)
      if (/"/.test(line.text) && !isScript) {
        set(convLinesAtom, appendDedup(get(convLinesAtom), { ...line, speaker: extractSpeaker(line.text) }, 200))
      } else {
        set(outputLinesAtom, appendMainDedup(get(outputLinesAtom), line))
        markOutputDirty()
      }
      break
    }
    case 'thoughts':
      set(thoughtLinesAtom, appendDedup(get(thoughtLinesAtom), { ...line, speaker: extractSpeaker(line.text) }, 200))
      break
    default: {
      const isHandUpdate = event.styles.some(s => s.preset === 'left' || s.preset === 'right')
      // The poller's own EXP report. Only the report's lines are held back —
      // the panel still reads them just below.
      const silentExp = silentExpLine(
        event.text,
        event.styles.some(s => s.preset === 'mono'),
      )
      if (!isHandUpdate && !silentExp) {
        if (isAtmospheric(event.text)) {
          // Atmospheric-item messages have no stream tag in DR; matched by
          // text and routed to the Atmo panel only (suppressed from main).
          set(atmoLinesAtom, [...get(atmoLinesAtom).slice(-199), line])
        } else if (DEATH_RE.test(event.text)) {
          // Deaths live only in the Deaths panel — suppress from main output.
          set(deathsAtom, [...get(deathsAtom).slice(-199), line])
        } else if (/^\*\s/.test(event.text) && (LOGON_RE.test(event.text) || LOGOFF_RE.test(event.text))) {
          // Logon/logoff/disconnect "* …" broadcasts live only in the
          // Connections panel — suppress from main output (they're spammy).
          // Gated on the leading "*" so the loose wording matches can't grab
          // ordinary chat that mentions adventures/shadows/home.
          const kind = LOGOFF_RE.test(event.text) ? 'off' : 'on'
          const text = event.text.replace(/^\*\s+/, '') // drop the "* " broadcast prefix
          set(logonLinesAtom, [...get(logonLinesAtom).slice(-199), { id: nextLineId(), text, timestamp: Date.now(), kind }])
        } else {
          set(outputLinesAtom, appendMainDedup(get(outputLinesAtom), line))
          markOutputDirty()
        }
      }
      expReportLine(get, set, event.text)
      break
    }
  }
}

/**
 * Hand content and the conversation mirrors, which see every line that reached
 * routing whatever stream it was on.
 */
export function mirrorLine(get: Getter, set: Setter, event: TextEvent, line: OutputLine): void {
  // Route hand content. The game says "Empty" for a bare hand, which is a state,
  // not an item — normalise it to '' here so there is one representation of empty
  // and every consumer can render it the same way. (Before this, a hand the game
  // had reported showed the literal "Empty" while one it had not yet reported fell
  // back to a component's own placeholder, so the same state looked different in
  // different panels.)
  if (event.styles.some(s => s.preset === 'left')) set(handsAtom, { ...get(handsAtom), left: handContent(event.text) })
  if (event.styles.some(s => s.preset === 'right')) set(handsAtom, { ...get(handsAtom), right: handContent(event.text) })
  // Also route main-stream speech/whisper/thought to their panels. appendDedup
  // handles the case where a line arrives on both the pushStream and the main
  // stream, so only the first copy is kept. Thoughts split off to their own
  // panel: on a live ESP network they otherwise drown out room conversation.
  const preset = event.styles.find(s => ['speech', 'whisper', 'thought'].includes(s.preset ?? ''))?.preset
  const quoted = /"/.test(event.text) && !/^\S+:\s/.test(event.text) && !/\.lic\b/.test(event.text)
  if (preset === 'thought' && event.stream !== 'thoughts') {
    set(thoughtLinesAtom, appendDedup(get(thoughtLinesAtom), { ...line, speaker: extractSpeaker(line.text) }, 200))
  } else if (preset && quoted) {
    set(convLinesAtom, appendDedup(get(convLinesAtom), { ...line, speaker: extractSpeaker(line.text) }, 200))
  }
}
