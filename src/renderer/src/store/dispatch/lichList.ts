import { atom } from 'jotai'
import type { Setter } from 'jotai'
import { parseLichList, type LichScript } from '../../lib/quickActions'

// ── Lich `;list` poll ─────────────────────────────────────────────────────────
// Lich has no push channel for "what's running", so the Scripts panel asks it the
// only way there is: send `;list` and read the one-line reply. The reply is
// parsed by parseLichList (lib/quickActions.ts) and, when the poll was ours,
// swallowed so the panel doesn't cost the player a screenful of chatter.
//
// The window is measured in eligible lines rather than milliseconds so a slow
// round-trip can't close it early; the prompt handler shuts it either way.
export const lichScriptsAtom = atom<LichScript[]>([])
let _lichListWait = 0
// How many of the in-flight `;list` polls want their reply hidden. A count, not a
// flag: overlapping polls are normal (see lichListLine).
let _lichListSilent = 0
// Counted in 'lich'-stream lines, which is where the reply lands — so game text
// can't consume the window. Generous because every running script's own chatter
// ([name: ...]) shares that stream, and someone with six scripts up can easily
// emit a few lines in the millisecond or two before Lich answers.
const LICH_LIST_WINDOW = 12

/** Open the read window before sending `;list`. Silent polls hide the reply. */
export const beginLichListAtom = atom(null, (_get, _set, silent: boolean) => {
  _lichListWait = LICH_LIST_WINDOW
  // A hand-typed `;list` means "show me" and outranks any background poll queued
  // behind it; a background poll just adds itself to the replies to swallow.
  if (silent) _lichListSilent++
  else _lichListSilent = 0
})

/** A hand-typed `;list`: read the reply for the Scripts panel, but leave it on screen. */
export function noteTypedLichList(): void {
  _lichListWait = LICH_LIST_WINDOW
  _lichListSilent = 0
}

/**
 * Lich's `;list` reply. Only read while a poll is in flight, so ordinary
 * `--- Lich:` notices are never mistaken for a script list.
 *
 * This is the 'lich' stream, NOT 'main': the parser retags every `--- Lich:`
 * line onto its own stream (see lichOutput in lib/sge-parser.ts) so Lich
 * chatter can be styled apart from game text. Gating this on 'main' meant it
 * never ran at all — the reply was neither parsed nor suppressed.
 *
 * A list reply nobody HERE typed is always someone's background poll — another
 * client on this session, most often the owner's Scripts panel while we're
 * watching it (this client opened no window for it). It still refreshes our
 * Scripts panel, but never reaches the game panel: only a hand-typed `;list`
 * (window open, nothing silent queued) is shown. True = swallowed.
 */
export function lichListLine(set: Setter, text: string): boolean {
  if (_lichListWait === 0) {
    const list = parseLichList(text)
    if (list) {
      set(lichScriptsAtom, list)
      return true
    }
  }
  if (_lichListWait > 0) {
    const list = parseLichList(text)
    if (list) {
      set(lichScriptsAtom, list)
      // More than one silent poll can be in flight at once — a second Scripts
      // panel mounted elsewhere, a duplicate client attached to the same server
      // session, or a slow reply overtaken by the next tick. Each reply claims
      // ONE of them; closing the window on the first is what let every reply
      // after it fall through into the game panel.
      if (_lichListSilent > 0) {
        _lichListSilent--
        _lichListWait = _lichListSilent > 0 ? LICH_LIST_WINDOW : 0
        return true
      }
      _lichListWait = 0
    } else if (text.trim()) {
      _lichListWait--
      if (_lichListWait === 0) _lichListSilent = 0 // window closed; nothing left to hide
    }
  }
  return false
}

export function resetLichList(): void {
  _lichListWait = 0
  _lichListSilent = 0
}
