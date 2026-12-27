import { useEffect, useRef, useState, useCallback } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { outputLinesAtom, echoCommandAtom, selfNameAtom } from '../../store/game'
import type { ConnectionStatus, OutputLine } from '../../store/game'
import { PromptTracker, replayedWithin, isSolicited, matchPrompt, type PromptEvent, type BlockLine } from '../../lib/actionPrompt'
import { addCapture, settleCapture } from '../../lib/promptCaptures'
import { playPing } from './Notifications'

// The login burst (banner, tips, news) is full of instructions; for this long after
// connecting only an already-escalating prompt is shown.
const LOGIN_QUIET_MS = 60_000
// Right after scrollback is replayed on a web reattach, its lines are old news.
const REPLAY_SKIP_MS = 1500
// Enter is ignored this long after the modal opens, so a keystroke meant for the
// command bar can't send the prefilled reply by accident.
const ENTER_GUARD_MS = 700
// At the top escalation level the chime repeats until the modal is answered.
const REPEAT_CHIME_MS = 4000
const CONTEXT_LINES = 6

// Only real game text: no layout scaffolding, echoes, room text or cards. Speech
// presets are NOT skipped here — the game may style a creature's lines as speech,
// and a prompt can be phrased that way; lib/actionPrompt skips players' speech by
// its text instead.
const SKIP_PRESETS = new Set(['echo', 'echo-script', 'system', 'roomname', 'roomdesc', 'roomexits', 'mono'])
function isCandidate(l: OutputLine): boolean {
  if (l.separator || l.divider || l.look || l.card || l.artwork || !l.text.trim()) return false
  return !l.styles?.some(s => SKIP_PRESETS.has(s.preset ?? ''))
}

const asBlockLine = (o: OutputLine): BlockLine => ({ text: o.text, separator: o.separator, preset: o.styles?.[0]?.preset })

function chime(level: 1 | 2 | 3): void {
  if (level === 1) {
    playPing(880)
    return
  }
  const peak = level === 2 ? 0.28 : 0.4
  playPing(880, peak)
  window.setTimeout(() => playPing(1175, peak), 180)
}

/**
 * Watches the main output for lines asking the character to type or say something
 * specific, and offers the reply in a modal: Send, Dismiss, or Not a prompt. Never
 * sends on its own. Repeats of the same prompt update the open modal and escalate
 * the alert instead of stacking.
 *
 * On the web the server does the watching (magiserver action-prompt-watch.ts, the
 * same detector), so it can still push to a phone while the app is closed; this
 * component only shows what it sends and reports back how each was answered. The
 * desktop app has no server in between and scans its own output, as does a web
 * page whose server predates the watcher.
 */
export function ActionPromptCenter({ status }: { status: ConnectionStatus }) {
  const output = useAtomValue(outputLinesAtom)
  const echoCommand = useSetAtom(echoCommandAtom)
  const selfName = useAtomValue(selfNameAtom)

  const [enabled, setEnabled] = useState(true)
  // `test`: made up by Settings → "Send a test"; Send just closes it.
  const [prompt, setPrompt] = useState<(PromptEvent & { test?: boolean }) | null>(null)
  const [reply, setReply] = useState('')
  const trackerRef = useRef(new PromptTracker())
  useEffect(() => {
    trackerRef.current.setSelf(selfName)
  }, [selfName])
  // The server's watcher, once it has answered: an older server without one leaves
  // this null, and the page keeps scanning for itself.
  const [server, setServer] = useState<NonNullable<typeof window.dr.actionPrompts> | null>(null)
  const ignoresRef = useRef<string[]>([])
  const openedAtRef = useRef(0)
  const promptRef = useRef(prompt)
  useEffect(() => {
    promptRef.current = prompt
  }, [prompt])
  const enabledRef = useRef(enabled)
  useEffect(() => {
    enabledRef.current = enabled
  }, [enabled])

  useEffect(() => {
    const load = () =>
      window.dr.settings.getAll().then(s => {
        setEnabled(s.actionPrompts?.enabled !== false)
        ignoresRef.current = s.actionPromptIgnores ?? []
        trackerRef.current.setIgnores(ignoresRef.current)
      })
    void load()
    window.addEventListener('settings:saved', load)
    return () => window.removeEventListener('settings:saved', load)
  }, [])

  const connectedAtRef = useRef(0)
  useEffect(() => {
    if (status === 'connected') connectedAtRef.current = Date.now()
  }, [status])

  // Ask again on each connect: the first try can land before the socket is up.
  useEffect(() => {
    const bridge = window.dr.actionPrompts
    if (!bridge || server) return
    bridge
      .caps()
      .then(() => setServer(bridge))
      .catch(() => {
        /* no watcher: scan locally */
      })
  }, [status, server])

  // Scan new main-output lines. The backlog present at mount is skipped.
  const lastIdRef = useRef<number | null>(null)
  useEffect(() => {
    if (server) return // the server watches (see above)
    if (lastIdRef.current === null) {
      lastIdRef.current = output.length ? output[output.length - 1]!.id : -1
      return
    }
    const now = Date.now()
    const replay = replayedWithin(REPLAY_SKIP_MS, now)
    for (let i = 0; i < output.length; i++) {
      const l = output[i]!
      if (l.id <= lastIdRef.current) continue
      lastIdRef.current = l.id
      if (replay || !enabledRef.current || !isCandidate(l)) continue
      if (!matchPrompt(l.text, '', selfName)) continue // cheap pre-check before the block walk
      const quiet = now - connectedAtRef.current < LOGIN_QUIET_MS
      const ev = trackerRef.current.observe(l.text, now, quiet, isSolicited(output, i, asBlockLine))
      if (!ev) continue
      const context = output
        .slice(Math.max(0, i - CONTEXT_LINES), i)
        .filter(c => !c.separator && c.text.trim())
        .map(c => c.text)
      addCapture({ at: now, text: ev.text, command: ev.command, seen: ev.seen, context })
      surface(ev)
    }
  }, [output, server, selfName])

  // Server mode: prompts arrive as events. One answered or set aside on another
  // device closes here too. Listening starts at mount, not once `caps` answers: the
  // prompt a tapped push is for arrives the moment the reopened app reattaches.
  useEffect(() => {
    const bridge = window.dr.actionPrompts
    if (!bridge) return
    const offShow = bridge.onShow(p => {
      setServer(bridge) // only a server with a watcher sends these
      if (!enabledRef.current) return
      const { context, ...ev } = p
      // "Not a prompt" is final here too, whatever the server's watcher decided
      // (a staff SEND always gets through).
      if (!ev.urgent && ignoresRef.current.includes(ev.key)) return
      if (!ev.test) addCapture({ at: Date.now(), text: ev.text, command: ev.command, seen: ev.seen, context })
      surface(ev)
    })
    const offClear = bridge.onClear(key => {
      if (promptRef.current?.key === key) setPrompt(null)
    })
    return () => {
      offShow()
      offClear()
    }
  }, [])

  const surface = (ev: PromptEvent & { test?: boolean }): void => {
    const open = promptRef.current
    // A different prompt, or none open: start fresh with its reply. The same one
    // coming back keeps whatever the player has typed into the box.
    if (!open || open.key !== ev.key) {
      setReply(ev.command)
      openedAtRef.current = Date.now()
    }
    setPrompt(ev)
    chime(ev.level)
    if (!document.hasFocus()) {
      try {
        new Notification(
          ev.urgent ? 'Urgent message: reply needed' : ev.stillRepeating ? 'The game is still asking' : 'The game is asking for a reply',
          { body: ev.text, requireInteraction: ev.level >= 2, silent: true, tag: 'action-prompt' },
        )
      } catch {
        /* not permitted */
      }
    }
  }

  // Top level: chime on a loop and flash the tab title until it's answered.
  useEffect(() => {
    if (!prompt || prompt.level < 3) return
    const base = document.title
    let flip = false
    const id = window.setInterval(() => {
      chime(3)
      flip = !flip
      document.title = flip ? '⚠ Reply needed' : base
    }, REPEAT_CHIME_MS)
    return () => {
      window.clearInterval(id)
      document.title = base
    }
  }, [prompt?.key, prompt?.level]) // eslint-disable-line react-hooks/exhaustive-deps -- restart the alarm for a new prompt or level, not for each repeat of the same one

  const close = useCallback(() => setPrompt(null), [])

  const send = useCallback(() => {
    const p = promptRef.current
    const cmd = reply.trim()
    if (!p || !cmd) return
    if (p.test) {
      void server?.resolve(p.key, 'sent')
      close()
      return
    }
    echoCommand(cmd)
    void window.dr.game.send(cmd)
    trackerRef.current.markSent(p.key, Date.now())
    void server?.resolve(p.key, 'sent')
    settleCapture(p.text, 'sent', cmd)
    close()
  }, [reply, echoCommand, close, server])

  const dismiss = useCallback(() => {
    const p = promptRef.current
    if (p) {
      settleCapture(p.text, 'dismissed')
      void server?.resolve(p.key, 'dismissed')
    }
    close()
  }, [close, server])

  const notAPrompt = useCallback(() => {
    const p = promptRef.current
    if (!p) return
    const next = [...new Set([...ignoresRef.current, p.key])]
    ignoresRef.current = next
    trackerRef.current.setIgnores(next)
    void window.dr.settings.patch({ actionPromptIgnores: next })
    settleCapture(p.text, 'not-a-prompt')
    void server?.resolve(p.key, 'not-a-prompt')
    close()
  }, [close, server])

  if (!prompt) return null

  const span = Math.round((prompt.lastAt - prompt.firstAt) / 1000)
  const spanText = span >= 120 ? `${Math.round(span / 60)}m` : `${span}s`
  return (
    <div
      className="modal-overlay action-prompt-overlay"
      role="presentation"
      onKeyDown={e => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          dismiss()
        }
      }}
    >
      <div className={`action-prompt level-${prompt.level}`} role="alertdialog" aria-labelledby="action-prompt-title">
        <div className="action-prompt-header">
          <span id="action-prompt-title" className="modal-title">
            {prompt.urgent ? 'Urgent message: reply needed' : prompt.stillRepeating ? 'Still asking' : 'The game is asking for a reply'}
          </span>
          {prompt.seen > 1 && (
            <span className="action-prompt-seen">
              seen {prompt.seen}× over {spanText}
            </span>
          )}
        </div>

        <div className="action-prompt-text">{prompt.text}</div>

        {prompt.test && (
          <div className="action-prompt-note">This is a test from Settings. Send just closes it; nothing goes to the game.</div>
        )}
        {prompt.stillRepeating && (
          <div className="action-prompt-note">It came back after the last reply — that reply may not have been what it wanted.</div>
        )}

        <input
          className="action-prompt-reply"
          value={reply}
          placeholder="It doesn't say what to reply. Type your answer"
          autoFocus
          spellCheck={false}
          onChange={e => setReply(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && Date.now() - openedAtRef.current > ENTER_GUARD_MS) {
              e.preventDefault()
              send()
            }
          }}
        />

        <div className="action-prompt-actions">
          <button className="login-btn-secondary" onClick={notAPrompt} data-tooltip="Never show this line again">
            Not a prompt
          </button>
          <span className="action-prompt-spacer" />
          <button className="login-btn-secondary" onClick={dismiss}>
            Dismiss
          </button>
          <button className="login-btn" onClick={send} disabled={!reply.trim()}>
            Send
          </button>
        </div>
      </div>
    </div>
  )
}
