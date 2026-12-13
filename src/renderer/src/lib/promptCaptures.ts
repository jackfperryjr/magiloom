/**
 * A local record of every action prompt the client surfaced: the line, the lines
 * just before it, and what the player did with it. Real prompts vary, so each
 * capture is another example to tune the detector with. Kept in localStorage
 * (per browser/profile, never sent anywhere), capped to the most recent few dozen.
 */

const KEY = 'magiloom.actionPromptCaptures'
const MAX = 50

export type CaptureOutcome = 'sent' | 'dismissed' | 'not-a-prompt'

export interface PromptCapture {
  at:       number
  text:     string
  command:  string
  seen:     number
  overrode: boolean
  context:  string[]        // the lines leading up to it, oldest first
  outcome?: CaptureOutcome
  reply?:   string          // what was actually sent, when it differed from the prefill
}

export function loadCaptures(): PromptCapture[] {
  try {
    const raw = localStorage.getItem(KEY)
    const v = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? v : []
  } catch { return [] }
}

function save(list: PromptCapture[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX))) } catch { /* storage full / unavailable */ }
}

export function addCapture(c: PromptCapture): void { save([...loadCaptures(), c]) }

/** Record what happened to the most recent capture of this line. */
export function settleCapture(text: string, outcome: CaptureOutcome, reply?: string): void {
  const list = loadCaptures()
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].text === text && !list[i].outcome) {
      list[i] = { ...list[i], outcome, ...(reply && reply !== list[i].command ? { reply } : {}) }
      save(list)
      return
    }
  }
}

export function clearCaptures(): void { try { localStorage.removeItem(KEY) } catch { /* ignore */ } }
