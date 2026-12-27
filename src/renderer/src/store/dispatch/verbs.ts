import { atom } from 'jotai'
import type { Getter, Setter } from 'jotai'

// ── Verbs (command autocomplete) ───────────────────────────────────────────────
// Populated once from the game's `VERB LIST` output during a silent sweep, then
// cached in settings. Raw lines look like "accept" or "accept (info)"; the
// "(info)" suffix marks verbs that have `VERB INFO` detail available.
const stripInfo = (v: string) => v.replace(/\s*\(info\)\s*$/i, '').trim()

export const verbRawAtom = atom<string[]>([])
export const verbsAtom = atom(get => Array.from(new Set(get(verbRawAtom).map(stripInfo).filter(Boolean))).sort())
export const verbsWithInfoAtom = atom(get => {
  const m: Record<string, true> = {}
  for (const v of get(verbRawAtom)) if (/\(info\)\s*$/i.test(v)) m[stripInfo(v).toLowerCase()] = true
  return m
})

const VERB_LINE_RE = /^[a-z][a-z'-]*( \(info\))?$/i
let _verbCapture = false
let _verbBuf: string[] = []
export function beginVerbCapture() {
  _verbCapture = true
  _verbBuf = []
}
export function endVerbCapture() {
  _verbCapture = false
  _verbBuf = []
}

// ── Verb info (VERB INFO detail for autocomplete popover) ──────────────────────
export interface VerbInfoEntry {
  syntax: string
  desc: string
}
export const verbInfoAtom = atom<Record<string, VerbInfoEntry[]>>({})
let _verbInfoName: string | null = null // armed flag: awaiting a VERB INFO block
let _verbInfoHeader: string | null = null // actual verb from the response header
let _verbInfoStarted = false
let _verbInfoBuf: string[] = []

export function beginVerbInfoCapture(name: string) {
  _verbInfoName = name.toLowerCase()
  _verbInfoHeader = null
  _verbInfoStarted = false
  _verbInfoBuf = []
}
function parseVerbInfo(name: string, lines: string[]): VerbInfoEntry[] {
  const entries: VerbInfoEntry[] = []
  for (const l of lines) {
    const t = l.trim()
    if (!t || /^syntax:$/i.test(t)) continue
    const first = (t.split(/\s+/)[0] ?? '').toUpperCase()
    if (first === name.toUpperCase()) {
      entries.push({ syntax: t, desc: '' })
    } else if (entries.length) {
      const e = entries[entries.length - 1]!
      e.desc = e.desc ? `${e.desc} ${t}` : t
    } else {
      entries.push({ syntax: '', desc: t })
    }
  }
  return entries
}

/** Silent VERB LIST sweep — capture single-token verb lines, suppress from output. True = swallowed. */
export function verbListLine(text: string): boolean {
  if (!_verbCapture) return false
  const t = text.trim()
  if (/^verb list /i.test(t)) return true
  if (VERB_LINE_RE.test(t)) {
    _verbBuf.push(t)
    return true
  }
  return false
}

/** Silent VERB INFO fetch — capture the detail block, suppress from output. True = swallowed. */
export function verbInfoLine(text: string): boolean {
  if (!_verbInfoName) return false
  const t = text.trim()
  if (!_verbInfoStarted) {
    if (/^verb info /i.test(t)) return true
    const h = t.match(/^Verb information for verb "([^"]+)"/i)
    if (h) {
      _verbInfoStarted = true
      _verbInfoHeader = h[1]!.toLowerCase()
      return true
    }
    return false
  }
  _verbInfoBuf.push(t)
  return true
}

/** Flush any verbs captured since the last prompt into the reactive atom. */
export function verbListPrompt(get: Getter, set: Setter): void {
  if (_verbCapture && _verbBuf.length > 0) {
    set(verbRawAtom, Array.from(new Set([...get(verbRawAtom), ..._verbBuf])).sort())
    _verbBuf = []
  }
}

/**
 * Finalize a VERB INFO fetch: parse the captured block and cache it under
 * the verb named in the response header (robust to fast re-highlighting).
 * Only commit once the response has actually begun (_verbInfoStarted) —
 * otherwise an unrelated prompt (vitals/exp updates fire constantly) that
 * lands between arming the capture and the reply arriving would commit an
 * empty entry, disarm the capture, and cache [] so it never refetches.
 */
export function verbInfoPrompt(get: Getter, set: Setter): void {
  if (_verbInfoName && _verbInfoStarted) {
    const name = _verbInfoHeader ?? _verbInfoName
    set(verbInfoAtom, { ...get(verbInfoAtom), [name]: parseVerbInfo(name, _verbInfoBuf) })
    _verbInfoName = null
    _verbInfoHeader = null
    _verbInfoStarted = false
    _verbInfoBuf = []
  }
}

export function resetVerbs(): void {
  _verbCapture = false
  _verbBuf = []
  _verbInfoName = null
  _verbInfoHeader = null
  _verbInfoStarted = false
  _verbInfoBuf = []
}
