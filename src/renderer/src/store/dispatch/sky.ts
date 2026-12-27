import { atom } from 'jotai'
import type { Getter, Setter } from 'jotai'
import type { GameEvent } from '../../lib/sge-parser'
import { correctionFromTimeLine, isTimeReportLine } from '../../lib/elanthianTime'
import { weatherFromLine, weatherFromReportLine, isWeatherHeaderLine, regionFromLine, CLEAR } from '../../lib/weather'
import { correctionFromMoonLine } from '../../lib/moons'
import { roomAtom, weatherAtom, serverWeatherSeenAtom, weatherRegionAtom, skyCorrectionAtom, skyAtom, moonCorrectionsAtom } from '../world'

// Ambient weather + Elanthian clock, read from game text and the server's own
// weather tag, plus the silent windows that keep background sky polls out of the
// game panel.

// When WEATHER was last asked for (silently or typed). A snapshot that lands soon
// after may be the reply rather than a push, and must not switch the poll off: if
// the tag only ever came back in reply, the first poll would silence all the rest.
let _weatherAskedAt = 0
const WEATHER_REPLY_MS = 5000

/** The player typed WEATHER (or an abbreviation). */
export function noteWeatherAsked(): void {
  _weatherAskedAt = Date.now()
}

// How many silently-requested sky replies (a background `weather`, the connect
// seed's `weather` + `time`) are still outstanding. Their report lines are
// suppressed from the main output until each has been claimed.
//
// This is a COUNT with a deadline, not a boolean closed by a setTimeout, because
// the timer version leaked on web and mobile. Two ways it failed there:
//   • the reply is one round trip further away (browser → server → Lich → DR), so
//     a slow link could outrun a fixed window; and
//   • a backgrounded tab / PWA freezes timers AND the socket together, so on
//     resume the "stop being silent" timeout fires first and the reply it was
//     covering arrives immediately after it — straight into the game panel.
// Counting claims and testing the deadline only when a LINE ARRIVES fixes both:
// nothing expires while the page is frozen, and two overlapping polls (a duplicate
// panel, a second attached client) each get their own reply swallowed instead of
// the first one closing the window on the second.
let _skyPending = 0
let _skyDeadline = 0
// Long enough to cover any real round trip; short enough that a reply which never
// comes can't silence a weather report the player asked for themselves.
const SKY_SILENT_MS = 30_000

/** True while a silent sky poll is outstanding (expiring a stale one in passing). */
function skySilent(): boolean {
  if (_skyPending > 0 && Date.now() > _skyDeadline) _skyPending = 0
  return _skyPending > 0
}
/** One outstanding silent reply has now been seen and suppressed. */
function skyReplyClaimed(): void {
  if (_skyPending > 0) _skyPending--
}

/** Arm the silent window before sending sky commands — one count per expected reply. */
export const beginSilentSkySeedAtom = atom(null, (_get, _set, replies: number = 1) => {
  _weatherAskedAt = Date.now()
  // Capped: replies that never arrive in a form we recognize would otherwise pile
  // up, and each new poll pushes the deadline out, so an unbounded count could
  // silence weather for the rest of the session. Three covers every real overlap.
  _skyPending = Math.min(_skyPending + replies, 3)
  _skyDeadline = Date.now() + SKY_SILENT_MS
})
/** Drop the window immediately (session reset / disconnect). */
export const endSilentSkySeedAtom = atom(null, () => {
  _skyPending = 0
})
// Non-blank lines still eligible to carry `weather`'s state sentence after its
// "You glance up at the sky." header. A small window (not strictly the next line)
// so a blank/interleaved line can't eat the reply — that used to leave the overlay
// stuck clear while it was actually raining.
let _weatherReportWait = 0
// Two non-blank lines: enough to survive one interleaved line, small enough that an
// ambient cloud message ("…disappear behind a thick bank of clouds.") arriving later
// can't be mistaken for the reply and clear a live rain overlay. Blank lines don't
// consume the window at all.
const WEATHER_REPORT_WINDOW = 2

/**
 * A main-stream line, after gags. Weather transition/report lines drive the
 * overlay (and stay visible in main); a TIME report (re)calibrates the
 * deterministic day/night clock. During the silent connect-time seed the report
 * lines are suppressed from the main output. True = swallowed.
 */
export function skyLine(get: Getter, set: Setter, text: string): boolean {
  // Desert prose switches the whole reading to the Muspar'i message set; the
  // region latches so it survives into lines that don't say either way.
  const region = regionFromLine(text)
  if (region) set(weatherRegionAtom, region)
  const season = get(skyAtom).season
  const readRegion = get(weatherRegionAtom)

  const w = weatherFromLine(text, season, readRegion)
  if (w) set(weatherAtom, w)
  // Indoors, `weather` replies "That's a bit hard to do while inside." — there's
  // no sky to read, so fade the weather overlay out (set clear).
  const inside = /hard to do while inside|can't (?:do that|see the sky) (?:while |from )?inside/i.test(text)
  if (inside) set(weatherAtom, CLEAR)
  // A TIME report verifies the closed-form clock; it only returns a value when
  // the report and the model actually disagree.
  const corrected = correctionFromTimeLine(text, Date.now(), get(skyCorrectionAtom))
  if (corrected !== null) set(skyCorrectionAtom, corrected)
  // Same for a passive moon rise/set broadcast: normally the model already
  // agrees and this is a no-op. The line stays visible in main (like weather).
  const mc = correctionFromMoonLine(text, Date.now(), get(moonCorrectionsAtom))
  if (mc) set(moonCorrectionsAtom, { ...get(moonCorrectionsAtom), [mc.name]: mc.correction })

  // The `weather` command prints "You glance up at the sky." then a state line
  // whose wording varies a lot ("The sky is a sharp, clear blue.", "A light rain
  // patters silently down from dark skies above."). We grade that line by POSITION
  // via weatherFromReportLine, which also resolves un-transcribed wordings by
  // keyword and defaults a precipitation-free sky description to clear — and flag
  // it so it's suppressed during a silent poll whatever it says.
  let reportLine = false
  if (_weatherReportWait > 0 && text.trim()) {
    const r = weatherFromReportLine(text, season, readRegion)
    if (r) {
      _weatherReportWait = 0
      reportLine = true
      if (!w && !inside) set(weatherAtom, r)
    } else {
      _weatherReportWait-- // not the reply (blank lines don't count) — keep waiting
      // Window used up without a wording we could grade: the reply is over
      // either way, so release the silent poll it belonged to rather than
      // leave it pending until the deadline (which would keep swallowing a
      // report the player asked for in the meantime).
      if (_weatherReportWait === 0 && skySilent()) skyReplyClaimed()
    }
  }
  if (isWeatherHeaderLine(text)) {
    // The state sentence sometimes rides on the header line itself; if it does,
    // it's already been graded (weatherFromLine strips the header), so don't open
    // a window that a later line could answer.
    const sameLine = weatherFromReportLine(text, season, readRegion)
    if (sameLine) {
      reportLine = true
      if (!w && !inside) set(weatherAtom, sameLine)
    }
    _weatherReportWait = sameLine ? 0 : WEATHER_REPORT_WINDOW
  }
  if (inside) _weatherReportWait = 0

  // Suppress the silent connect-seed / background weather-poll output from the
  // main window: the "glance up" header, its (any-wording) state line, plus the
  // recognized weather / time / indoors replies.
  if (skySilent()) {
    // The lines that END a reply claim one outstanding poll; the header only
    // opens it. A weather TRANSITION line (`w` on its own) is the game
    // volunteering a change, not an answer, so it's hidden during the window
    // but never counted against it.
    const timeReport = isTimeReportLine(text)
    if (reportLine || inside || timeReport) skyReplyClaimed()
    if (w || inside || reportLine || timeReport || isWeatherHeaderLine(text)) return true
  }
  return false
}

/** The server telling us the weather outright (<drWeather>). */
export function drWeather(get: Getter, set: Setter, event: Extract<GameEvent, { type: 'drWeather' }>): void {
  // The server telling us the weather outright, instead of us grading prose
  // as it scrolls past. A snapshot for some other room (stale, or a remote
  // view) must not repaint this one's sky; "0" always means here.
  if (!get(serverWeatherSeenAtom) && Date.now() - _weatherAskedAt > WEATHER_REPLY_MS) set(serverWeatherSeenAtom, true)
  const here = get(roomAtom).uid
  if (event.room !== '0' && here && event.room !== here) return
  if (event.status === 'unavailable') {
    set(weatherAtom, CLEAR)
    return
  }
  // The text is the WEATHER report sentence, so it goes through the same
  // grader as the report: the corpus first, then keyword fallbacks.
  const region = regionFromLine(event.text)
  if (region) set(weatherRegionAtom, region)
  const w = weatherFromReportLine(event.text, get(skyAtom).season, get(weatherRegionAtom))
  if (w) set(weatherAtom, w)
}

export function resetSky(): void {
  _skyPending = 0
  _weatherReportWait = 0
}
