/**
 * Action prompts: game text that tells the character to type or say something in
 * particular ("…type RESPOND now", "…say 'apples'"), nudges or asks it to do
 * something ("A bee is buzzing near your head. Maybe you should swat it.", "A
 * rabbit tells you to JUMP"), speaks to it by name, or is a staff SEND. Spotting
 * one opens a modal with the reply filled in where the line makes it clear, so the
 * player can answer it with one click
 * instead of reading back through the scroll. Nothing here sends anything — the
 * modal does, and only when the player presses Send.
 *
 * Pure logic, no React: what counts as a prompt, how its reply is pulled out, and
 * the per-prompt history that drives escalation when a prompt keeps coming back.
 *
 * Shared with magiserver (src/lib/action-prompt.ts), which runs the same detector
 * for web sessions so it can push to a phone while the app is closed. Keep the two
 * files identical.
 */

export interface PromptMatch {
  command: string    // the reply to prefill; empty when the line doesn't say
  key:     string    // normalized identity: repeats of the same prompt share it
  urgent?: boolean   // a staff message: always shown, at the top level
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
// item text, the login banner, and other players' offers. These never open the
// window, even repeating faster and faster (a script stuck retrying STOW does
// exactly that); only the player's own "Not a prompt" list gets that override.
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
  /\bkick yourself in the shin\b/,                                // DUMP JUNK with nothing to dump
  /\bI seen the janitor\b/,                                       // a gnome running ahead of the janitor
  /\bDebt Collector's Office\b/,
  /^The Elven gardener\b/,                                        // town ambience
  /\bpages through her ledger\b/,                                 // bank balance
  /\bbeckoning you to stray from the safe\b/,                     // a room description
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

function capsCommand(text: string, context: string): string | null {
  const m = text.match(CAPS_CUE_RE)
  if (!m || m.index === undefined) return null
  // A lone two-letter word ("I", "OK") isn't a command.
  const words = m[2].split(' ')
  if (words[0].length < CAPS_TOKEN_MIN && words.length === 1) return null
  let cmd = m[2].toLowerCase()
  // "…you should SWAT it": the object is in lower case, after the capitals.
  const after = text.slice(m.index + m[0].length).match(/^\s+(it|him|her|them)\b/i)
  if (after) cmd += ' ' + (subjectNoun(text, m.index) ?? subjectNoun(context) ?? after[1].toLowerCase())
  return /^say$/i.test(m[1]) ? `say ${cmd}` : cmd
}

// ── Suggestions and requests ─────────────────────────────────────────────────────
// Some prompts don't spell the command out; they nudge, in plain prose: "A bee is
// buzzing near your head. Maybe you should swat it." Or something asks outright:
// "A rabbit tells you to JUMP." The reply is the action, with "it" swapped for what
// the line is about: "swat bee". A survey of a year of logs found this phrasing
// almost nowhere else, and where it does appear ("you should be able to climb
// down", "you should be holding that first") the verb is a state, not an action,
// so those verbs are ruled out.
// Advice only: "could", "must" and "need to" were all over the logs in ordinary
// text ("something you could wipe the floor with", "you need to open the book
// first"), so "could" counts only after maybe/perhaps, and the other two not at all.
// "whether you should…" is musing, not advice.
const SUGGEST_RE = /\b(?<!(?:whether|if) )(?:(?:maybe|perhaps) you could|you (?:(?:really|probably|just|definitely|certainly|surely|truly) )?(?:should|ought to|might want to|may want to|had better|'d better)|why (?:not|don't you)|go ahead and)\s+([a-z][^.!?;:]*)/i
const REQUEST_RE = /\b(?:tell|want|ask|urge|beg|beckon|motion|gesture|signal|command|order|implore|encourage|invite|challenge|dare)(?:s|ing|ed)?(?: for)? you to\s+([a-z][^.!?;:]*)/i
const FILLER_RE = /^(?:just|really|probably|perhaps|maybe|simply|quickly|gently|please|go ahead and|try to|try and|at least)\s+/i
const NOT_AN_ACTION = new Set([
  'be', 'been', 'being', 'have', 'has', 'had', 'avoid', 'wait', 'exit', 'consider', 'know',
  'not', 'never', 'realize', 'see', 'find', 'feel', 'think', 'remember', 'learn', 'do',
  'probably', 'also', 'still', 'already', 'swear', 'tell', 'expect', 'hope', 'want', 'need',
])
// The action ends where the sentence turns to something else.
const ACTION_END_RE = /,|\s+(?:before|so|or|if|because|while|until|lest|unless|but|instead|when|and then|and see|to see|to make|to keep|to get)\b/i
const TRAILING_RE = /\s+(?:now|away|off|already|again|first|soon|immediately|right away|at once|too|then|gently|quickly|carefully|softly|politely|kindly|quietly|back)$/i
const DROP_WORDS = new Set(['the', 'a', 'an', 'that', 'this', 'those', 'these', 'some'])
const PRONOUNS   = new Set(['it', 'him', 'her', 'them'])
const MAX_ACTION_WORDS = 8

// What a line is about: the head of its first "A/The …" phrase — "A silly little
// bee is flying…" → "bee". Prose, not a parse: it stops at the first verb-looking
// word or preposition and takes the word before it.
const SUBJECT_RE = /\b(?:[Aa]n?|[Tt]he|[Ss]ome)\s+((?:[a-z][\w'-]*\s+){0,5}?[a-z][\w'-]*)(?=\s+(?:is|are|was|were|has|have|seems?|appears?|keeps?|continues?|starts?|begins?|\w+ing|\w+s|around|near|about|over|at|by|in|on|from|across|through|toward|towards|past|beside|behind|under|above|onto|into|up|down|and)\b|\s*[,.!?])/

function subjectNoun(text: string, before = text.length): string | null {
  const m = text.slice(0, before).match(SUBJECT_RE)
  if (!m) return null
  const head = m[1].trim().split(/\s+/).pop() ?? ''
  return head.replace(/'s$/, '').toLowerCase() || null
}

const insideQuotes = (text: string, index: number): boolean =>
  ((text.slice(0, index).match(/["“”]/g) ?? []).length) % 2 === 1

/** An action phrase as a command: "say hi to it" → "say hi bee", "wave to me" →
 *  "wave rabbit" (`me` being whoever is speaking). */
function actionCommand(phrase: string, noun: string | null, speaker: string | null = null): string | null {
  phrase = phrase.replace(/\s+for (?:me|us)\b/i, '')
  while (FILLER_RE.test(phrase)) phrase = phrase.replace(FILLER_RE, '')
  phrase = phrase.split(ACTION_END_RE)[0].trim()
  while (TRAILING_RE.test(phrase)) phrase = phrase.replace(TRAILING_RE, '')

  let words = phrase.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length || NOT_AN_ACTION.has(words[0])) return null
  words = words
    .filter(w => !DROP_WORDS.has(w))
    .map(w => PRONOUNS.has(w) && noun ? noun
      : (w === 'me' || w === 'us') && speaker ? speaker
      : w === 'your' ? 'my' : w)
  // "say hi to it" → "say hi bee"; "wave at it" → "wave bee".
  if (words[0] === 'say') {
    const to = words.lastIndexOf('to')
    if (to > 1 && to === words.length - 2) words.splice(to, 1)
  } else if (words.length > 2 && /^(?:at|to|toward|towards)$/.test(words[1])) {
    words.splice(1, 1)
  }
  if (words.length < 1 || words.length > MAX_ACTION_WORDS) return null
  return words.join(' ')
}

// Inside quotation marks it is someone talking ("…insisting, 'You must come see,
// Mum!'"), which ambient scenes are full of. Speech aimed at the character is
// handled separately below.
function phraseCommand(re: RegExp, text: string, context: string): string | null {
  const m = text.match(re)
  if (!m || m.index === undefined || insideQuotes(text, m.index)) return null
  const noun = subjectNoun(text, m.index) ?? subjectNoun(context)
  return actionCommand(m[1], noun, noun)
}

/** The reply a line asks for, or null when it doesn't ask for one. `context` is the
 *  line before it, for working out what "it" means when this line doesn't say. */
export function extractCommand(text: string, context = ''): string | null {
  return quotedCommand(text) ?? capsCommand(text, context)
    ?? phraseCommand(SUGGEST_RE, text, context) ?? phraseCommand(REQUEST_RE, text, context)
}

// ── Speech aimed at the character ────────────────────────────────────────────────
// A creature or prop that speaks to the character, by name or "to you", is asking
// for something even when it doesn't say what: "A rabbit hops up to you and says,
// 'Jump!'", or a question. Players are left out (their lines open with their
// name), and so is speech that isn't aimed at anyone.
const QUOTE_RE  = /["“]([^"”]+)["”]?/
const AT_YOU_RE = /\b(?:to|at|toward|towards|before|beside|around|near) you\b|\b(?:tells|taps|nudges|pokes|tugs at) you\b|\byour (?:direction|way)\b/i
// A line that opens with a name and then a verb is a player (or a named NPC)
// acting; so is a quote followed by a name and a speech verb ('"Hi!" Bob exclaims').
const NAMED_ACTOR_RE = /^(?:\[[^\]]*\]\s*)?(?!(?:A|An|The|Some|It|He|She|They|Suddenly|Just|Then|Slowly|Quietly|Abruptly)\b)[A-Z][a-z'-]+ [a-z]|["”],?\s+(?!(?:He|She|It|They)\b)[A-Z][a-z'-]+ (?:says|asks|exclaims|whispers|yells|shouts|calls|cries|replies|adds)\b/
// A short line of speech that opens with one of these isn't an order.
const NOT_IMPERATIVE = new Set([
  'i', 'you', 'we', 'he', 'she', 'it', 'they', 'my', 'your', 'our', 'this', 'that', 'there', 'here',
  'what', 'who', 'where', 'why', 'how', 'when', 'which', 'is', 'are', 'was', 'were', 'do', 'does',
  'did', 'can', 'could', 'will', 'would', 'should', 'shall', 'may', 'might', 'must', 'have', 'has',
  'am', 'hello', 'hi', 'hey', 'oh', 'ah', 'aye', 'yes', 'no', 'well', 'greetings', 'welcome', 'never',
  'thank', 'thanks', 'good', 'a', 'an', 'the', 'if', 'and', 'but', 'so', 'not', "let's", "i'm", "it's",
  'now', 'congratulations', 'free', 'please',
])
const MAX_ORDER_WORDS = 5

function directedSpeech(text: string, self: string): { quote: string; speaker: string | null } | null {
  const m = text.match(QUOTE_RE)
  if (!m || m.index === undefined || NAMED_ACTOR_RE.test(text)) return null
  // Only the sentence that carries the speech says who it is aimed at: "…hops up
  // to you and says, '…'", or "'Now that,' he winks at you". A later sentence is
  // something else happening: a creature chants a spell, then "hurls the frozen
  // limb at you!" is combat, not speech to the character.
  const lead = text.slice(0, m.index)
  const before = lead.split(/[.!?]["”]?\s+/).pop() ?? ''
  const rest = text.slice(m.index + m[0].length)
  const after = /^\s*[a-z]/.test(rest) ? rest.split(/[.!?]/)[0] : ''
  // Chanting is a spell being cast, not someone talking.
  if (/\b(?:chants?|intones?|incants?|invokes?)\b/i.test(before + ' ' + after)) return null
  const named = self.length >= 3 && new RegExp(`\\b${self}\\b`).test(`${before} ${m[1]} ${after}`)
  if (!named && !AT_YOU_RE.test(`${before} ${after}`)) return null
  return { quote: m[1], speaker: subjectNoun(lead) ?? subjectNoun(after) }
}

/** "Refia, jump for me!" → "jump"; "Wave to me!" → "wave rabbit". Null when the
 *  speech isn't a short order. */
function orderCommand(quote: string, self: string, speaker: string | null): string | null {
  let q = quote.trim()
  if (self.length >= 3) q = q.replace(new RegExp(`^${self}\\b[,!]?\\s*|,?\\s*\\b${self}\\b(?=\\s*[.!?]|\\s*$)`, 'g'), '')
  q = q.replace(FILLER_RE, '')
  const sentence = q.match(/^[^.!?]*[.!?]?/)?.[0] ?? ''
  if (sentence.endsWith('?')) return null   // a question, not an order
  const clause = sentence.replace(/[.!?]$/, '').trim()
  const words = clause.split(/\s+/).filter(Boolean)
  if (!words.length || words.length > MAX_ORDER_WORDS) return null
  const first = words[0].toLowerCase().replace(/[^a-z']/g, '')
  if (!first || NOT_IMPERATIVE.has(first)) return null
  return actionCommand(clause, speaker, speaker)
}

// ── Staff messages ───────────────────────────────────────────────────────────────
// A SEND, a message from the game's staff, always needs an answer: shown at the
// top level whatever the ignore list, the login window or a recent command says.
// Its exact form isn't known, so this is loose: "[SEND]…", "SEND[Name]…", or a
// line opening with SEND.
const URGENT_RE = /(?:^\s*\[?|\[)SEND\b/

export function isUrgent(text: string): boolean {
  return URGENT_RE.test(text)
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

/** A prompt-shaped line, before ignores are considered. `self` is the character's
 *  name, for speech that addresses it. The command can be empty: speech aimed at
 *  the character that doesn't say what it wants still opens the window. */
export function matchPrompt(text: string, context = '', self = ''): PromptMatch | null {
  const t = text.trim()
  if (!t) return null
  self = self.replace(/[^A-Za-z'-]/g, '')
  if (isUrgent(t)) return { command: extractCommand(t, context) ?? '', key: promptKey(t), urgent: true }
  if (t.length > 400 || isConversation(t)) return null
  const command = extractCommand(t, context)
  if (command) return { command, key: promptKey(t) }
  const d = directedSpeech(t, self)
  if (!d) return null
  const reply = extractCommand(d.quote, context) ?? orderCommand(d.quote, self, d.speaker) ?? ''
  return { command: reply, key: promptKey(t) }
}

// ── Repeats and escalation ───────────────────────────────────────────────────────
// A prompt nobody answers comes back, and comes back faster. Each sighting raises
// the alert level; a line on the player's ignore list that starts doing that is shown anyway,
// since one wrong "Not a prompt" click mustn't be able to hide the real thing.

export const ESCALATE_MIN_SEEN = 4
const HISTORY_WINDOW_MS = 30 * 60_000
// Copies of a line this close together are one sighting: the game sometimes sends
// a line twice in one burst, and a zero gap would read as "faster every time".
const SAME_SIGHTING_MS = 1000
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
  escalating: boolean // the last sightings came faster each time
  stillRepeating: boolean   // came back within the watch window after a reply was sent
  urgent:   boolean   // a staff message
}

// Each of the last two gaps must be at least this much shorter than the one before.
// Steady repeats don't count: a script loop answering on a regular beat repeats
// steadily, and jitter alone rarely shrinks the gap by this margin twice running.
const SPEEDUP = 0.85

/** The last three gaps between sightings each shrink by a real margin: it's speeding up. */
export function isEscalating(times: number[]): boolean {
  if (times.length < ESCALATE_MIN_SEEN) return false
  const [a, b, c, d] = times.slice(-4)
  const g1 = b - a, g2 = c - b, g3 = d - c
  return g2 <= g1 * SPEEDUP && g3 <= g2 * SPEEDUP
}

// ── Solicited lines ──────────────────────────────────────────────────────────────
// The game answers a command in one block: the command's echo (typed, or a script's
// "[name]>cmd" line), the response, then the game's prompt (a separator in the
// output). A real prompt arrives on its own, in a block nobody asked for. So a line
// whose block contains a command echo is a response, not a prompt.

export interface BlockLine { text: string; separator?: boolean; preset?: string }

const ECHO_PRESETS = new Set(['echo', 'echo-script'])
const ECHO_LOOKBACK = 60

/** Is the line at `index` part of a response to a command? Looks back through its
 *  block (to the previous separator) for an echo. `view` reads a line in place, so
 *  callers needn't copy their buffer. */
export function isSolicited<T>(lines: readonly T[], index: number, view: (l: T) => BlockLine): boolean {
  for (let i = index - 1, n = 0; i >= 0 && n < ECHO_LOOKBACK; i--, n++) {
    const l = view(lines[i])
    if (l.separator) return false
    if (ECHO_PRESETS.has(l.preset ?? '') || SCRIPT_RE.test(l.text)) return true
  }
  return false
}

export class PromptTracker {
  private states = new Map<string, PromptState>()
  private prev = ''   // the line before, which may say what a prompt's "it" is
  private self = ''   // the character's name
  constructor(private ignores: Set<string> = new Set()) {}

  setIgnores(keys: Iterable<string>): void { this.ignores = new Set(keys) }
  setSelf(name: string): void { this.self = name }

  /**
   * Feed one game line. Returns an event when the modal should open or update;
   * null when the line isn't a prompt, or is a routine one that isn't escalating.
   * `quiet` (the login burst) records the sighting but only surfaces a prompt that
   * is already escalating. `solicited` (a response to a command) never surfaces an
   * ignored line, and otherwise needs escalation too.
   */
  observe(text: string, now: number, quiet = false, solicited = false): PromptEvent | null {
    const prev = this.prev
    this.prev = text
    const m = matchPrompt(text, prev, this.self)
    if (!m) return null
    this.prune(now)

    let s = this.states.get(m.key)
    if (!s) {
      s = { key: m.key, text: text.trim(), command: m.command, seen: 0, times: [], ignored: false }
      this.states.set(m.key, s)
    }
    const last = s.times[s.times.length - 1]
    if (last !== undefined && now - last < SAME_SIGHTING_MS) return null
    s.seen++
    s.times.push(now)
    if (s.times.length > 20) s.times.shift()
    const seeded = isSeedIgnored(text)
    s.ignored = seeded || this.ignores.has(m.key)

    const escalating = isEscalating(s.times)
    const urgent = !!m.urgent
    if (!urgent && seeded) return null
    if (!urgent && s.ignored && (solicited || !escalating)) return null
    if (!urgent && (quiet || solicited) && !escalating) return null

    const stillRepeating = s.sentAt !== undefined && now - s.sentAt <= AFTER_SEND_WATCH_MS
    return {
      key: s.key, text: s.text, command: s.command, seen: s.seen,
      level: urgent || s.seen >= 3 ? 3 : s.seen === 2 ? 2 : 1,
      firstAt: s.times[0], lastAt: now,
      overrode: s.ignored && !urgent, escalating, stillRepeating, urgent,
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
