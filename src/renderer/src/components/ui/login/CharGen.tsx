import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { useLatest } from '../../../hooks/useLatest'
import { Back } from './Shell'

// ─── Character creation ───────────────────────────────────────────────────────
// DragonRealms' character generator is a game session in its own right (see
// main/chargen.ts; on the web the server holds that socket). It talks line-oriented text over the Wizard front end, so
// this screen is a console: the generator's own prompts, the choices for the
// current question lifted into clickable tiles, and a command line for anything
// that has to be typed (a name, an age).

/** Visible text of one generator line: Wizard control codes and tags removed. */
function cleanGenLine(line: string): string {
  let text = line
    .split('\x1c')[0]!
    .split('\x1b')[0]! // Wizard control codes (\x1c GSx…) end the visible text
    .replace(/\r/g, '')
  // Strip tags until none are left, so a removal can't splice a new tag together.
  for (let prev = ''; prev !== text;) {
    prev = text
    text = text.replace(/<[^>]*>/g, '')
  }
  return text
}

interface GenOption {
  cmd: string
  label: string
}

const GEN_RACES = ['Human', 'Dwarven', 'Elven', 'Halfling', "Gor'Tog", 'Elothean', "S'Kra Mur", 'Gnome', 'Kaldar', 'Prydaen', 'Rakash']
const GEN_FINISH = 'FINISH'
const GEN_START_OVER = 'START OVER'
const GEN_YES_NO: GenOption[] = [
  { cmd: 'CHOOSE 1', label: 'Yes' },
  { cmd: 'CHOOSE 2', label: 'No' },
]

/** Questions the generator asks without printing the answers as a list. Checked
 *  only when the screen offered no explicit choices of its own. */
const GEN_PROMPTS: { test: RegExp; options: GenOption[] }[] = [
  {
    test: /What gender would you like your character to be\?/i,
    options: [
      { cmd: 'CHOOSE MALE', label: 'Male' },
      { cmd: 'CHOOSE FEMALE', label: 'Female' },
    ],
  },
  { test: /There are 11 races in Elanthia\./i, options: GEN_RACES.map((label, i) => ({ cmd: `CHOOSE ${i + 1}`, label })) },
  {
    test: /Would you like to choose your features\?/i,
    options: [
      { cmd: 'CHOOSE 1', label: 'Customize features' },
      { cmd: 'CHOOSE 2', label: 'Random features' },
    ],
  },
  { test: /Are you sure you want to use the name /i, options: GEN_YES_NO },
  { test: /Would you like to choose your age\?/i, options: GEN_YES_NO },
  {
    test: /\(Y\/N\)\?/i,
    options: [
      { cmd: 'Y', label: 'Yes' },
      { cmd: 'N', label: 'No' },
    ],
  },
]

/** The generator's current screen: what it has written since the player's last answer. */
function genScreen(lines: string[]): string[] {
  let from = lines.length
  while (from > 0 && !lines[from - 1]!.startsWith('> ')) from--
  return lines.slice(from).slice(-60)
}

// The last screen before the game: a summary (Name:, Gender:, …) under this line.
// FINISH from here creates the character and drops it into the world.
const GEN_FINAL_REVIEW = /ready to enter the world of Elanthia/i
// The appearance summary, once every feature has been picked.
const GEN_FEATURE_REVIEW = /You are now finished choosing your features\./i

/** The new character's name, if `lines` currently show the final review. */
function genFinalName(lines: string[]): string | null {
  const screen = genScreen(lines).map(cleanGenLine)
  if (!screen.some(l => GEN_FINAL_REVIEW.test(l))) return null
  const fromReview = screen.map(l => /^\s*Name:\s*([A-Za-z][A-Za-z'-]*)/i.exec(l)?.[1]).find(Boolean)
  if (fromReview) return fromReview
  // No summary line to read — fall back to the name the player last confirmed.
  const all = lines.map(cleanGenLine).join('\n')
  const confirmed = [...all.matchAll(/Are you sure you want to use the name ([A-Za-z][A-Za-z'-]*)\?/gi)]
  return confirmed.at(-1)?.[1] ?? null
}

/**
 * Clickable choices for the generator's current question — everything it has
 * written since the player's last answer, so a finished question's choices never
 * linger. Explicit choices win: <d cmd> links, else "N) label" entries on the same
 * line. Failing those, a known question supplies its own (GEN_PROMPTS).
 */
function genOptions(lines: string[]): GenOption[] {
  const screen = genScreen(lines)
  const out = new Map<string, GenOption>()
  for (const raw of screen) {
    const links = [...raw.matchAll(/<d\s+cmd=['"]([^'"]+)['"][^>]*>([^<]+)<\/d>/gi)]
    for (const m of links) out.set(m[1]!.trim().toUpperCase(), { cmd: m[1]!.trim(), label: m[2]!.trim() })
    if (links.length) continue
    for (const m of cleanGenLine(raw).matchAll(/(\d+)\)\s+(.+?)(?=\s{2,}\d+\)|\s*$)/g)) {
      const cmd = `CHOOSE ${m[1]}`
      out.set(cmd, { cmd, label: m[2]!.trim() })
    }
  }
  const text = screen.map(cleanGenLine).join(' ')
  if (out.size === 0) {
    for (const o of GEN_PROMPTS.find(p => p.test.test(text))?.options ?? []) out.set(o.cmd, o)
  }
  // Finish and Start Over are typed commands the review screens offer in prose,
  // so no list carries them. Give each a tile wherever the screen names it, and
  // both on the two reviews that are known to accept them.
  const review = GEN_FEATURE_REVIEW.test(text) || GEN_FINAL_REVIEW.test(text)
  if ((review || /\bfinish\b/i.test(text)) && !out.has(GEN_FINISH)) {
    out.set(GEN_FINISH, { cmd: GEN_FINISH, label: 'Finish' })
  }
  if ((review || /\bstart over\b/i.test(text)) && !out.has(GEN_START_OVER)) {
    out.set(GEN_START_OVER, { cmd: GEN_START_OVER, label: 'Start Over' })
  }
  return [...out.values()].slice(0, 48)
}

export function CharGenScreen({
  onLeave,
  onCreated,
}: {
  onLeave: () => void
  /** The final Finish went through: enter the game as this character. */
  onCreated: (name: string) => void
}) {
  const [lines, setLines] = useState<string[]>([])
  const [ended, setEnded] = useState(false)
  const [error, setError] = useState(() => (window.dr.chargen ? '' : "Character creation isn't available here."))
  const [input, setInput] = useState('')
  const tailRef = useRef('')
  const logRef = useRef<HTMLDivElement>(null)
  // The generator announces the session with a Wizard \x1cGSB code and then sits
  // silent until the client sends a line. `seen` counts chunks, so the nudge can
  // tell whether anything arrived on its own in the meantime.
  const nudgedRef = useRef(false)
  const seenRef = useRef(0)
  // Set when Finish is sent from the final review: the name to enter the game as
  // once the generator has answered and gone quiet. `linesRef`/`onCreatedRef` give
  // the socket listeners (registered once) the current values.
  const pendingRef = useRef<string | null>(null)
  const linesRef = useRef<string[]>([])
  const onCreatedRef = useLatest(onCreated)
  useLayoutEffect(() => {
    linesRef.current = lines
  })

  useEffect(() => {
    const api = window.dr.chargen
    if (!api) return // error already set: see its initial state
    let nudge: ReturnType<typeof setTimeout> | undefined
    let quiet: ReturnType<typeof setTimeout> | undefined
    // Hand over to the game once the generator has answered the final Finish and
    // stopped writing. If it answered by showing the review again, the Finish
    // didn't take (the generator said why) and the player is still creating.
    const settle = () => {
      const name = pendingRef.current
      if (!name) return
      pendingRef.current = null
      if (genFinalName(linesRef.current)) return
      onCreatedRef.current(name)
    }
    const unsubs = [
      api.onData(chunk => {
        if (pendingRef.current) {
          clearTimeout(quiet)
          quiet = setTimeout(settle, 1500)
        }
        const seen = ++seenRef.current
        if (!nudgedRef.current && chunk.includes('\x1cGSB')) {
          nudgedRef.current = true
          nudge = setTimeout(() => {
            if (seenRef.current === seen) void api.send('')
          }, 600)
        }
        // Reassemble across chunk boundaries — the generator does not align its
        // writes to line ends.
        tailRef.current += chunk.replace(/\r/g, '')
        const parts = tailRef.current.split('\n')
        tailRef.current = parts.pop() ?? ''
        if (parts.length) setLines(prev => [...prev, ...parts].slice(-400))
      }),
      api.onError(m => setError(m)),
      api.onClosed(() => {
        setEnded(true)
        clearTimeout(quiet)
        settle()
      }),
    ]
    void api.start().then(r => {
      if (!r.ok) {
        setError(r.error)
        setEnded(true)
      }
    })
    return () => {
      clearTimeout(nudge)
      clearTimeout(quiet)
      unsubs.forEach(fn => fn())
      void api.stop()
    }
  }, [onCreatedRef])

  // Follow the tail as the generator writes.
  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines])

  const send = (cmd: string) => {
    if (ended || !cmd.trim()) return
    pendingRef.current = cmd.trim().toUpperCase() === GEN_FINISH ? genFinalName(lines) : null
    setLines(prev => [...prev, `> ${cmd}`].slice(-400))
    void window.dr.chargen?.send(cmd)
  }

  const options = ended ? [] : genOptions(lines)

  return (
    <>
      {/* Top-centre of the wide card, beside the mascot in its corner. */}
      <div className="login-chargen-head">
        <div className="login-screen-title">Create a character</div>
        <p className="login-hint">
          {ended
            ? 'The generator session has ended. Sign in again — a character you finished creating will be in the list.'
            : "Answer the generator's prompts. When you finish, you'll enter the game as your new character."}
        </p>
      </div>
      <div className="login-log login-chargen-log" ref={logRef}>
        {lines.length === 0 && !error && <div className="login-log-line">Entering the character generator…</div>}
        {lines.map((l, i) => {
          const text = l.startsWith('> ') ? l : cleanGenLine(l)
          return text.trim() ? (
            <div key={i} className={'login-log-line' + (l.startsWith('> ') ? ' login-chargen-echo' : '')}>
              {text}
            </div>
          ) : null
        })}
      </div>
      {options.length > 0 && (
        <div className="login-chargen-options">
          {options.map(o => (
            <button key={o.cmd} className="login-chargen-option" onClick={() => send(o.cmd)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
      {!ended && (
        <div className="login-chargen-entry">
          <input
            className="login-input"
            value={input}
            autoFocus
            placeholder="Type a command…"
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                send(input)
                setInput('')
              }
            }}
          />
          <button
            className="login-btn"
            onClick={() => {
              send(input)
              setInput('')
            }}
          >
            Send
          </button>
        </div>
      )}
      {error && <div className="login-error">{error}</div>}
      <Back onClick={onLeave} />
    </>
  )
}
