import { atom } from 'jotai'
import type { Getter, Setter } from 'jotai'
import type { TextStyle } from '../../lib/sge-parser'
import { WealthReader, mergeWealth } from '../../lib/wealth'
import { wealthAtom } from '../character'

// The Wealth panel's reader (WEALTH, or the Wealth/Debt/purchases tail of INFO)
// and the silent INFO it refreshes with.

let _wealthReader: WealthReader | null = null

// Silent INFO: the Wealth panel refreshes by sending INFO (the one command that
// carries all three sections) and hiding the reply. INFO's reply is one
// <output class="mono"> block opening with "Name: … Race: …", so the window
// swallows that block and closes at the prompt that ends it — recognised by the
// reply, never by a timer (a timer raced the round trip on web; see the sky seed).
// _silentInfoPrompts is only the give-up budget if the reply never comes.
let _silentInfoPending = false
let _silentInfoActive = false
let _silentInfoPrompts = 0
const INFO_START_RE = /^Name:\s.*\bRace:/
const SILENT_INFO_PROMPTS = 4

export const beginSilentInfoAtom = atom(null, () => {
  _silentInfoPending = true
  _silentInfoActive = false
  _silentInfoPrompts = SILENT_INFO_PROMPTS
})

/** The player typed INFO or WEALTH: they asked to see it, so nothing is hidden. */
export function cancelSilentInfo(): void {
  _silentInfoPending = false
  _silentInfoActive = false
}

export function commitWealth(get: Getter, set: Setter): void {
  if (!_wealthReader) return
  const report = _wealthReader.report
  _wealthReader = null
  set(wealthAtom, { ...mergeWealth(get(wealthAtom), report), at: Date.now() })
}

/**
 * A main-stream line, before gags so a gagged line can't blind the panel; the
 * lines stay visible unless this is the panel's own silent INFO. True = swallowed.
 */
export function wealthLine(get: Getter, set: Setter, text: string, styles: TextStyle[]): boolean {
  const isMono = styles.some(s => s.preset === 'mono')
  if (_silentInfoPending && !_silentInfoActive && isMono && INFO_START_RE.test(text.trim())) {
    _silentInfoActive = true
  }
  if (_wealthReader && !_wealthReader.feed(text)) commitWealth(get, set)
  if (!_wealthReader && WealthReader.isHeader(text)) _wealthReader = new WealthReader()
  // Swallow the silent INFO block, plus the blank line DR sends ahead of it.
  if (_silentInfoActive && (isMono || !text.trim())) return true
  if (_silentInfoPending && !_silentInfoActive && !text.trim()) return true
  return false
}

/** The prompt ends a wealth report, and closes (or spends budget on) a silent INFO. */
export function wealthPrompt(get: Getter, set: Setter): void {
  commitWealth(get, set)
}
export function silentInfoPrompt(): void {
  if (_silentInfoActive) {
    _silentInfoActive = false
    _silentInfoPending = false
  } else if (_silentInfoPending && --_silentInfoPrompts <= 0) _silentInfoPending = false
}

export function resetWealth(): void {
  _wealthReader = null
  _silentInfoPending = false
  _silentInfoActive = false
}
