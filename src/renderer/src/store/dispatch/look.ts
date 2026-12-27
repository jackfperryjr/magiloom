import type { Getter, Setter } from 'jotai'
import { selfNameAtom } from '../character'
import { outputLinesAtom, appendMain, nextLineId, markOutputDirty } from '../output'
import { lookCharacterName, selfLookName } from '../../lib/lookName'

// ── LOOK-at-player capture ─────────────────────────────────────────────────────
// A "look <player>" reply is "You see NAME, a RACE." + description lines, ending
// at a prompt. We buffer it and emit one portrait "look card" (avatar + text).
let _lookCapturing = false
let _lookSelf = false
let _lookBuf: string[] = []
// Target of the most recent "look <name>" command, used to key a portrait for
// LOOK replies that carry no name in their text (see LOOK_HAZE_RE). Set by
// echoCommandAtom, consumed and cleared when a LOOK block is flushed.
let _pendingLookTarget = ''
// Matches the first line of both "You see …, a RACE." (others) and "You are …, a
// RACE." (yourself). Anchored on the trailing ", a/an <Race>." so it doesn't fire
// on ordinary "You are …" lines. The name is NOT taken from this line — a prefix
// title ("Blood Channeler Elanarie …") makes the first word unreliable — see the
// per-case extraction in lookPrompt.
const LOOK_START_RE = /^You (?:see|are) [A-Z][^,]*?,.*\ban?\s+[A-Z][A-Za-z' -]*\.?\s*$/
// Special themed LOOKs whose first line is the whole description and does NOT open
// with "You see NAME, a RACE." A shrouded character ("<Name> seems to be wrapped
// in dark shadows / enveloped in a dark cloak, concealing all but <his/her> empty
// hands.") or a Duskruin/Celestial cosmetic seen "Through a <colour> haze, you
// see a <race> Champion/Aspect … with … eyes." lookPortrait.ts renders bespoke
// prompts for these; here we just need to capture the block.
const LOOK_CONCEAL_RE =
  /^[A-Z][\w'-]+ seems to be (?:wrapped in dark shadows|enveloped in a dark cloak), concealing all but (?:his|her|their|its)\s+empty hands\b/
const LOOK_HAZE_RE = /^Through an?\s+.+?\s+haze,\s+you see an?\s+.+?\s+with\s+.+/i

// Stable short key derived from a LOOK's text (FNV-1a). Used to file a nameless
// haze-cosmetic portrait under the LOOK itself, so identical hazes share one
// cached image rather than being (mis)attributed to whoever was looked at.
function hashLook(text: string): string {
  const norm = text.toLowerCase().replace(/\s+/g, ' ').trim()
  let h = 0x811c9dc5
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** Whether a LOOK block is being read right now. */
export const lookCapturing = (): boolean => _lookCapturing

/** Remember who a typed "look <name>" targeted (already capitalised). */
export function setPendingLookTarget(name: string): void {
  _pendingLookTarget = name
}

/**
 * LOOK at a player: buffer the description block (suppressing the raw lines) so
 * the prompt handler can emit it as a single portrait card. True = swallowed.
 */
export function lookLine(text: string): boolean {
  if (_lookCapturing) {
    _lookBuf.push(text)
    return true
  }
  if (LOOK_START_RE.test(text)) {
    _lookCapturing = true
    _lookSelf = /^You are\b/.test(text)
    _lookBuf = [text]
    return true
  }
  // Themed LOOKs (shrouded / haze) whose first line IS the description.
  if (LOOK_CONCEAL_RE.test(text) || LOOK_HAZE_RE.test(text)) {
    _lookCapturing = true
    _lookSelf = false
    _lookBuf = [text]
    return true
  }
  return false
}

/**
 * Flush a captured LOOK block as a single portrait card. The avatar key is
 * the character's FIRST name: for yourself it follows "You are"; for others
 * the first line may carry a prefix title, so take it from the second line,
 * which always leads with the name ("Elanarie has …").
 */
export function lookPrompt(get: Getter, set: Setter): void {
  if (!(_lookCapturing && _lookBuf.length)) return
  const blob = _lookBuf.join(' ')
  let rawName: string
  if (_lookSelf) {
    rawName = selfLookName(_lookBuf[0]!, get(selfNameAtom))
  } else if (LOOK_HAZE_RE.test(blob)) {
    // Haze cosmetic: the LOOK carries no character name and the portrait
    // depicts a generic hazed figure, not a person — so key it to the LOOK
    // text itself. Identical hazes then share one cached image instead of
    // being filed under whoever we happened to look at.
    rawName = 'haze-' + hashLook(blob)
  } else if (/\bconcealing all but (?:his|her|their|its)\s+empty hands\b/i.test(blob)) {
    // Shrouded: the concealed line leads with the character's name.
    rawName = _lookBuf.find(l => /\bseems to be\b/i.test(l))?.match(/^([A-Z][\w'-]+)/)?.[1] ?? _pendingLookTarget
  } else {
    // Key the portrait to the character's FIRST name, never a title or
    // surname — see lib/lookName.ts.
    rawName = lookCharacterName(_lookBuf, _pendingLookTarget)
  }
  // A description line can lead with a possessive ("Refia's …"); strip the
  // trailing 's so the key matches the avatar/portrait ("refia", not "refia's").
  const name = rawName.replace(/'s$/i, '').replace(/'$/, '')
  set(
    outputLinesAtom,
    appendMain(get(outputLinesAtom), {
      id: nextLineId(),
      text: _lookBuf.join('\n'),
      styles: [],
      stream: 'main',
      timestamp: Date.now(),
      look: { name, lines: _lookBuf, self: _lookSelf },
    }),
  )
  markOutputDirty()
  _lookCapturing = false
  _lookSelf = false
  _lookBuf = []
  _pendingLookTarget = ''
}

export function resetLook(): void {
  _lookCapturing = false
  _lookSelf = false
  _lookBuf = []
  _pendingLookTarget = ''
}
