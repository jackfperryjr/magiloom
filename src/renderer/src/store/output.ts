import { atom } from 'jotai'
import type { LinkSpan, TextStyle, StreamId } from '../lib/sge-parser'
import { CardTracker, type CardKind } from '../lib/outputCards'
import type { DropCause } from '../lib/disconnect'

// The output buffers (main game panel plus the side panels fed from game text) and
// the helpers every writer goes through: line ids, the buffer cap, report-card
// tagging, and the "new content since the last prompt" flag that spaces chunks out.

// ── Output lines ──────────────────────────────────────────────────────────────
export interface OutputLine {
  id: number
  text: string
  styles: TextStyle[]
  stream: StreamId
  timestamp: number
  links?: LinkSpan[]
  bolds?: string[] // inline-bold substrings within `text`
  separator?: boolean
  divider?: string // labeled separator line (e.g. "Disconnected")
  dividerNote?: string // why, shown beside the divider's time (e.g. "Closed by the game server")
  speaker?: string // for conversation lines: who is talking (for the avatar)
  look?: { name: string; lines: string[]; self?: boolean; profile?: boolean } // LOOK-at-player block: portrait card (self = our own LOOK; profile = a PROFILE reply, never generates a portrait)
  artwork?: string // official picture id from <resource picture>: an artwork card
  card?: CardKind // inside a report card (EXP / INFO / SPELLS / KHRI) — lib/outputCards
  cardStart?: boolean // the card's first line
}

// Pull the speaker out of a speech/whisper/thought line so the conversation
// panel can show their avatar. DR speech leads with the speaker after an
// optional [Channel] prefix; "You say/whisper/think" is the local character.
const SPEAKER_RE = /^([A-Z][a-z'-]+)\b/
export function extractSpeaker(text: string): string | undefined {
  const t = text.replace(/^\s*\[[^\]]*\]\s*/, '').trimStart()
  if (/^You\b/.test(t)) return 'You'
  return t.match(SPEAKER_RE)?.[1]
}

// One id sequence for every line and feed entry, so React keys never collide.
let lineId = 0
export const nextLineId = (): number => lineId++

export const mkLine = (text: string, styles: OutputLine['styles'], stream: StreamId, links?: LinkSpan[], bolds?: string[]): OutputLine => ({
  id: lineId++,
  text,
  styles,
  stream,
  timestamp: Date.now(),
  links,
  bolds,
})

// Set whenever new content lands in the main output; the next server prompt
// (end of a command response) flushes a separator so each chunk is spaced out.
let _outputDirty = false
export const markOutputDirty = (): void => {
  _outputDirty = true
}
/** Whether anything landed since the last separator, clearing the flag. */
export const takeOutputDirty = (): boolean => {
  const dirty = _outputDirty
  _outputDirty = false
  return dirty
}
export const mkSeparator = (): OutputLine => ({
  id: lineId++,
  text: '',
  styles: [],
  stream: 'main',
  timestamp: Date.now(),
  separator: true,
})

// Rolling cap on the main output buffer. Configurable from settings (Output
// Buffer Size) via setOutputBufferSize; a smaller buffer means fewer retained
// lines → fewer DOM nodes and smaller per-append array copies. Previously the
// cap was hardcoded to 5000 at every call site and the setting was ignored.
let _outputBufferSize = 5000
export function setOutputBufferSize(n: number): void {
  if (Number.isFinite(n) && n >= 100) _outputBufferSize = Math.floor(n)
}
// Append `line` to the main output, trimming to the current buffer cap. Kept as
// a helper so the cap lives in one place.
// Report cards are tagged here, on the way in — every main-output line passes
// through appendMain, and a separator (end of a command's response) closes a card.
// Script echoes and system notes are left out of the card without closing it.
const _cards = new CardTracker()
function tagCard(line: OutputLine): OutputLine {
  if (line.separator || line.divider || line.look || line.artwork) {
    _cards.end()
    return line
  }
  const preset = line.styles[0]?.preset
  if (preset === 'echo-script' || preset === 'system') return line
  const tag = _cards.line(line.text)
  return tag ? { ...line, ...tag } : line
}
export const appendMain = (lines: OutputLine[], line: OutputLine): OutputLine[] => [...lines.slice(-(_outputBufferSize - 1)), tagCard(line)]

// Skip appending if the last line in the array is identical and was added within
// 300 ms — catches protocol-level duplicates (e.g. double-fired IPC listeners).
// `max` defaults to the main output buffer cap; side panels pass their own.
export function appendDedup(lines: OutputLine[], line: OutputLine, max: number = _outputBufferSize): OutputLine[] {
  const last = lines[lines.length - 1]
  if (last && last.text === line.text && line.timestamp - last.timestamp < 300) return lines
  return [...lines.slice(-(max - 1)), line]
}

// appendDedup for the main output: the same duplicate guard, but the line goes in
// through appendMain so it is tagged for a report card. Ordinary game text arrives
// this way — calling appendDedup directly here left EXP/INFO/SPELLS/KHRI untagged.
export function appendMainDedup(lines: OutputLine[], line: OutputLine): OutputLine[] {
  const last = lines[lines.length - 1]
  if (last && last.text === line.text && line.timestamp - last.timestamp < 300) return lines
  return appendMain(lines, line)
}

/** Session reset: no pending separator, no card left open. */
export function resetOutput(): void {
  _outputDirty = false
  _cards.end()
}

// Main game output (stream = 'main' + echoes)
export const outputLinesAtom = atom<OutputLine[]>([])

// Append a labeled "Disconnected" divider to the main output, marking
// where the connection dropped and (`note`) why. Guarded so repeated disconnect
// events (or a disconnect with no intervening output) don't stack multiple dividers.
export const appendDisconnectNoticeAtom = atom(null, (get, set, note?: string) => {
  const lines = get(outputLinesAtom)
  if (lines[lines.length - 1]?.divider) return
  set(
    outputLinesAtom,
    appendMain(lines, {
      id: lineId++,
      text: '',
      styles: [],
      stream: 'main',
      timestamp: Date.now(),
      divider: 'Disconnected',
      dividerNote: note,
    }),
  )
})

// The most recent drop of a LIVE connection and what caused it (lib/disconnect).
// `seq` makes every drop a distinct value, so two in a row with the same cause still
// re-run whatever is watching — the auto-reconnect (hooks/useAutoReconnect).
export const lastDropAtom = atom<{ seq: number; cause: DropCause; note: string } | null>(null)

// Stream-specific lines
export const expLinesAtom = atom<OutputLine[]>([])
export const combatLinesAtom = atom<OutputLine[]>([])
export const atmoLinesAtom = atom<OutputLine[]>([])
export const convLinesAtom = atom<OutputLine[]>([])
// ESP / amunet traffic — the `thoughts` stream, plus any `thought`-preset line that
// arrives untagged on main. Deliberately separate from convLinesAtom: thoughts are a
// different conversation from the one happening in the room, and mixing them made the
// Conversation panel unreadable on a busy network.
export const thoughtLinesAtom = atom<OutputLine[]>([])
export const deathsAtom = atom<OutputLine[]>([])

// ── Connections (logon / logoff / disconnect monitor) ──────────────────────────
// A timestamped feed of connection events: this character's own connect/disconnect
// (fed from GameLayout) plus game lines announcing others logging on/off or link-
// dying. Shown in the Connections panel; matched lines also stay in main output.
export interface LogonEntry {
  id: number
  text: string
  timestamp: number
  kind: 'on' | 'off'
}
export const logonLinesAtom = atom<LogonEntry[]>([])

export const appendLogonAtom = atom(null, (get, set, e: { text: string; kind: 'on' | 'off' }) => {
  set(logonLinesAtom, [...get(logonLinesAtom).slice(-199), { id: lineId++, text: e.text, timestamp: Date.now(), kind: e.kind }])
})

// Append a line emitted by a running native .cmd script to the main output,
// styled like a script echo.
export const appendScriptOutputAtom = atom(null, (get, set, text: string) => {
  const line = mkLine(text, [{ preset: 'echo-script' }], 'main')
  set(outputLinesAtom, appendMain(get(outputLinesAtom), line))
})

// Append a client/Lich diagnostic line (SGE auth, Lich manager status, connection,
// script-engine errors, the main-process log) to the main output, styled as a dim
// system notice. This is where the old dedicated Lich log side panel now flows.
export const appendSystemLineAtom = atom(null, (get, set, text: string) => {
  const line = mkLine(text, [{ preset: 'system' }], 'main')
  set(outputLinesAtom, appendMain(get(outputLinesAtom), line))
})
