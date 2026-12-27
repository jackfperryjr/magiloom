import { atom } from 'jotai'
import type { Getter, Setter } from 'jotai'
import type { TextStyle } from '../../lib/sge-parser'
import { type ProfileInfo, profilesAtom } from '../character'
import { outputLinesAtom, appendMain, nextLineId, markOutputDirty } from '../output'

// Two readers of PROFILE replies: the silent fetch behind the character menu's
// summary, and the portrait card a typed PROFILE renders as.

// Recognized "Key: Value" labels in a PROFILE block. During the fetch window
// these are captured (and suppressed from the main output), then parsed for the
// menu summary; any other output during the window passes through untouched.
const PROFILE_LABEL_RE =
  /^(Name|Race|Profession|Gender|Age|Circle|Guild|House|Spouse|Roleplay Stance|PvP Stance|Citizenship|Disposition|Marital Status):\s*(.+)$/i
let _profileCaptureName: string | null = null
let _profileBuf: string[] = []

function parseProfile(lines: string[]): ProfileInfo {
  const info: ProfileInfo = {}
  for (const l of lines) {
    const m = l.match(PROFILE_LABEL_RE)
    if (!m) continue
    const key = m[1]!.toLowerCase()
    const val = m[2]!.trim()
    if (key === 'name') info.name = val
    else if (key === 'spouse') info.spouse = val
    else if (key === 'guild' || key === 'profession') info.guild = val
    else if (key === 'roleplay stance') info.roleplay = val
    else if (key === 'pvp stance') info.pvp = val
  }
  return info
}

export const beginProfileCaptureAtom = atom(null, (_get, _set, name: string) => {
  _profileCaptureName = name.trim().toLowerCase()
  _profileBuf = []
})
export const endProfileCaptureAtom = atom(null, (get, set) => {
  const name = _profileCaptureName
  _profileCaptureName = null
  if (name && _profileBuf.length) {
    set(profilesAtom, { ...get(profilesAtom), [name]: parseProfile(_profileBuf) })
  }
  _profileBuf = []
})

/**
 * Silent PROFILE fetch — the response is a self-contained
 * <output class="mono"> block, so suppress the whole block from the main
 * output (including optional free-form fields like "Features" that aren't
 * in PROFILE_LABEL_RE) and capture the recognized "Key: Value" lines for
 * the character-menu summary. Non-mono output during the window passes
 * through untouched. True = swallowed.
 */
export function silentProfileLine(text: string, styles: TextStyle[]): boolean {
  if (!_profileCaptureName) return false
  const t = text.trim()
  if (/^profile\b/i.test(t)) return true
  const isMonoLine = styles.some(s => s.preset === 'mono')
  if (isMonoLine || PROFILE_LABEL_RE.test(t)) {
    if (PROFILE_LABEL_RE.test(t)) _profileBuf.push(t)
    return true
  }
  return false
}

// ── PROFILE card ──────────────────────────────────────────────────────────────
// "profile <name>" replies with a right-aligned label block:
//                 Name: Penello Highwind
//                 Race: Human                 Spouse: Uninterested
//             Features: Penello has a soft-featured face …
//      Roleplay Stance: Light
//           PvP Stance: Closed
// It renders as the LOOK portrait card, keyed to the first name — but with only
// the image already set for that character (PROFILE text isn't a physical
// description, so it never generates a portrait). The opening Name line carries
// nothing after the name, which is what tells it from INFO's "Name: … Race: …".
// The block ends at the prompt or at the first line that isn't "Label: value",
// so script chatter landing mid-reply isn't swallowed into the card.
const PROFILE_START_RE = /^\s*Name:\s+([A-Z][\w'-]*)(?:\s+[A-Z][\w'-]*)*\s*$/
const PROFILE_ROW_RE = /^\s*[A-Z][A-Za-z ]*:\s/
let _profileCardName = ''
let _profileCardBuf: string[] = []
// PROFILE packs two fields on some rows ("Race: Human      Spouse: Uninterested");
// the card is HTML, which would collapse the gap, so each field gets its own line.
function splitProfileRow(text: string): string[] {
  return text.trim().split(/\s{2,}(?=[A-Z][A-Za-z ]*:\s)/)
}
// Emit the buffered PROFILE block as one card and disarm the capture.
function flushProfile(get: Getter, set: Setter) {
  set(
    outputLinesAtom,
    appendMain(get(outputLinesAtom), {
      id: nextLineId(),
      text: _profileCardBuf.join('\n'),
      styles: [],
      stream: 'main',
      timestamp: Date.now(),
      look: { name: _profileCardName, lines: _profileCardBuf, profile: true },
    }),
  )
  markOutputDirty()
  _profileCardName = ''
  _profileCardBuf = []
}

/**
 * A main-stream line, seen by the PROFILE card reader. `lookCapturing` is whether a
 * LOOK block is already being read (a profile never opens inside one). True = swallowed.
 */
export function profileCardLine(get: Getter, set: Setter, text: string, lookCapturing: boolean): boolean {
  if (_profileCardName) {
    if (PROFILE_ROW_RE.test(text)) {
      _profileCardBuf.push(...splitProfileRow(text))
      return true
    }
    flushProfile(get, set) // a non-row line ends the block; it renders as usual below
  } else if (!lookCapturing) {
    const m = PROFILE_START_RE.exec(text)
    if (m) {
      _profileCardName = m[1]!
      _profileCardBuf = [text.trim()]
      return true
    }
  }
  return false
}

/** The prompt ends an open PROFILE card. */
export function profileCardPrompt(get: Getter, set: Setter): void {
  if (_profileCardName) flushProfile(get, set)
}

export function resetProfile(): void {
  _profileCaptureName = null
  _profileBuf = []
  _profileCardName = ''
  _profileCardBuf = []
}
