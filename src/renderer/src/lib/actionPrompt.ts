/**
 * Action prompts: game text that tells the character to type or say something in
 * particular ("…type RESPOND now", "…say 'apples'"). Spotting one opens a modal
 * with the reply already filled in, so the player can answer it with one click
 * instead of reading back through the scroll. Nothing here sends anything — the
 * modal does, and only when the player presses Send.
 *
 * Pure logic, no React: what counts as a prompt, how its reply is pulled out, and
 * the per-prompt history that drives escalation when a prompt keeps coming back.
 */

export interface PromptMatch {
  command: string   // the reply to prefill
  key:     string   // normalized identity: repeats of the same prompt share it
}

// ── Lines that are never prompts, whatever they contain ─────────────────────────
// Players' speech, thoughts and whispers quote things people say, and script
// output echoes commands. Only a NAMED speaker (a player, or you) is skipped: a
// creature or "A voice" speaking is game narration, and a prompt may well be
// phrased that way, so those still count.
const SPEECH_RE   = /^(?:\[[^\]]*\]\s*)?(?!(?:A|An|The|Some)\b)(?:You|[A-Z][a-z'-]+) (?:says?|asks?|exclaims?|whispers?|yells?|shouts?|thinks?|belts? out|signs?|murmurs?|mutters?|sings?|declares?)\b/
const SCRIPT_RE   = /^\s*(?:\[[\w/.-]+\]|DRC[A-Z]*:|---|>)/

// ── Instruction-shaped lines the game sends that are routine ─────────────────────
// From a survey of a year of real logs: every unsolicited "type X"-shaped line
// fell into one of these families. Hints that follow your own command, shop and
// item text, the login banner, and other players' offers.
export const SEED_IGNORES: RegExp[] = [
  /\b[A-Z]{2,}(?: [A-Z]{2,})? (?:HELP|INFO)\b/,                 // "Type 'STOW HELP'", "EXP HELP", "MAIL INFO"
  /\bto wake up and start learning again, type:? AWAKEN/i,
  /\bSHOP\b/,
  /\bPUT \S+ ON \{HOME\}/,
  /\bsimply PUT it on the appropriate book\b/i,
  /^You (?:think you )?can [A-Z]{3,}\b/,                           // "You can PULL the stampbook…"
  /\b(?:instruction booklet|STUDY (?:it|the \w+) to learn more)\b/,
  /\boffers you\b.*\bEnter ACCEPT\b/,
  /^You offer your\b/,
  /\bsumm?oning the janitor\b/,
  /\byou must LISTEN TO\b/,
  /\bMAIL COLLECT\b/,
  /\bType (?:QUIT or EXIT|RPA)\b/,
  /\b(?:NEWS(?: NEXT| \d+)?|BOOST(?: BRIDGE)?|BONUS)\b/,
  /\(Say 'ah'!\)/,
  /\(Use [A-Z]/,                                                   // spell-preference footers
  /\bVerbs that can be used with\b/,
  /^\s*[A-Z]{3,}: /,                                               // "PUSH: roll down the sleeves" verb menus
  /\bRAISE it again\b/,
  /\bTo (?:set|clear) flags?, type\b/,                            // SET command help
  /^You (?:overhear|hear the voices? of)\b/,                       // ambient passers-by chatter
]

// ── Pulling the reply out of a prompt ────────────────────────────────────────────
// The game spells out what it wants: a quoted phrase, or a command in capitals
// after a cue word. Tried in order; the first hit wins.
const QUOTED_RE = /\b(type|enter|say|respond with|reply with|answer with)\s*:?\s*["'“‘]([^"'”’]{1,60})["'”’]/i
// Case matters for the command (capitals are the signal) but not the cue, which
// can open a sentence — hence the spelled-out first letters, not an /i flag.
const CAPS_CUE_RE = /\b([Tt]ype|[Ee]nter|[Ss]ay|[Pp]lease|[Ss]imply|[Nn]ow|[Mm]ust|[Ss]hould|[Tt]hen)\s*:?\s+([A-Z][A-Z0-9'-]+(?: [A-Z0-9][A-Z0-9'-]*)*)\b/
const CAPS_TOKEN_MIN = 3

function quotedCommand(text: string): string | null {
  const m = text.match(QUOTED_RE)
  if (!m) return null
  const phrase = m[2].trim()
  if (!phrase) return null
  return /^say$/i.test(m[1]) ? `say ${phrase}` : phrase
}

function capsCommand(text: string): string | null {
  const m = text.match(CAPS_CUE_RE)
  if (!m) return null
  // A lone two-letter word ("I", "OK") isn't a command.
  const words = m[2].split(' ')
  if (words[0].length < CAPS_TOKEN_MIN && words.length === 1) return null
  const cmd = m[2].toLowerCase()
  return /^say$/i.test(m[1]) ? `say ${cmd}` : cmd
}

/** The reply a line asks for, or null when it doesn't ask for one. */
export function extractCommand(text: string): string | null {
  return quotedCommand(text) ?? capsCommand(text)
}

/** Identity for repeats: case, numbers and spacing don't make a prompt new. */
export function promptKey(text: string): string {
  return text.toLowerCase().replace(/\d+/g, 'N').replace(/\s+/g, ' ').trim()
}

export function isConversation(text: string): boolean {
  return SPEECH_RE.test(text.trim()) || SCRIPT_RE.test(text)
}

export function isSeedIgnored(text: string): boolean {
  return SEED_IGNORES.some(re => re.test(text))
}

/** A prompt-shaped line, before ignores are considered. */
export function matchPrompt(text: string): PromptMatch | null {
  const t = text.trim()
  if (!t || t.length > 400 || isConversation(t)) return null
  const command = extractCommand(t)
  return command ? { command, key: promptKey(t) } : null
}

// ── Repeats and escalation ───────────────────────────────────────────────────────
// A prompt nobody answers comes back, and comes back faster. Each sighting raises
// the alert level; a line on an ignore list that starts doing that is shown anyway,
// since one wrong "Not a prompt" click mustn't be able to hide the real thing.

export const ESCALATE_MIN_SEEN = 3
const HISTORY_WINDOW_MS = 30 * 60_000
const AFTER_SEND_WATCH_MS = 30_000

export interface PromptState {
  key:       string
  text:      string
  command:   string
  seen:      number
  times:     number[]
  ignored:   boolean   // matched a seed family or the player's ignore list
  sentAt?:   number
}

export interface PromptEvent {
  key:      string
  text:     string
  command:  string
  seen:     number
  level:    1 | 2 | 3
  firstAt:  number
  lastAt:   number
  overrode: boolean   // shown despite an ignore, because it is escalating
  stillRepeating: boolean   // came back within the watch window after a reply was sent
}

/** Gaps between sightings are non-increasing over the last three: it's speeding up (or steady). */
export function isEscalating(times: number[]): boolean {
  if (times.length < ESCALATE_MIN_SEEN) return false
  const [a, b, c] = times.slice(-3)
  return (c - b) <= (b - a)
}

export class PromptTracker {
  private states = new Map<string, PromptState>()
  constructor(private ignores: Set<string> = new Set()) {}

  setIgnores(keys: Iterable<string>): void { this.ignores = new Set(keys) }

  /**
   * Feed one game line. Returns an event when the modal should open or update;
   * null when the line isn't a prompt, or is a routine one that isn't escalating.
   * `quiet` (e.g. the login burst) records the sighting but only surfaces a
   * prompt that is already escalating.
   */
  observe(text: string, now: number, quiet = false): PromptEvent | null {
    const m = matchPrompt(text)
    if (!m) return null
    this.prune(now)

    let s = this.states.get(m.key)
    if (!s) {
      s = { key: m.key, text: text.trim(), command: m.command, seen: 0, times: [], ignored: false }
      this.states.set(m.key, s)
    }
    s.seen++
    s.times.push(now)
    if (s.times.length > 20) s.times.shift()
    s.ignored = this.ignores.has(m.key) || isSeedIgnored(text)

    const escalating = isEscalating(s.times)
    if ((s.ignored || quiet) && !escalating) return null

    const stillRepeating = s.sentAt !== undefined && now - s.sentAt <= AFTER_SEND_WATCH_MS
    return {
      key: s.key, text: s.text, command: s.command, seen: s.seen,
      level: s.seen >= 3 ? 3 : s.seen === 2 ? 2 : 1,
      firstAt: s.times[0], lastAt: now,
      overrode: s.ignored, stillRepeating,
    }
  }

  /** The player sent the reply: start watching for the prompt to come back. */
  markSent(key: string, now: number): void {
    const s = this.states.get(key)
    if (s) s.sentAt = now
  }

  private prune(now: number): void {
    for (const [k, s] of this.states) {
      if (now - s.times[s.times.length - 1] > HISTORY_WINDOW_MS) this.states.delete(k)
    }
  }
}

// ── Scrollback replay ────────────────────────────────────────────────────────────
// The web app re-sends recent scrollback when it reattaches. Those lines are old
// news; the detector skips anything processed right after a replay chunk.
let _lastReplayAt = 0
export function noteReplay(now = Date.now()): void { _lastReplayAt = now }
export function replayedWithin(ms: number, now = Date.now()): boolean { return now - _lastReplayAt < ms }
