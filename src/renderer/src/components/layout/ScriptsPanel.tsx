import { useState, useEffect, useCallback } from 'react'
import { useSetAtom, useAtomValue } from 'jotai'
import { lichScriptsAtom, beginLichListAtom } from '../../store/game'
import { quickActionCommand, quickActionLabel, type QuickAction } from '../../lib/quickActions'

// ── Scripts side panel ────────────────────────────────────────────────────────
// Two sections, both about *doing* rather than browsing: the quick buttons the
// player configured (Settings → Hotkeys), and everything currently active —
// native .cmd scripts and, when Lich is attached, Lich's own. The .cmd library
// listing lives in Settings → Scripts; this panel deliberately doesn't repeat it.
interface ScriptStatus {
  id: number
  name: string
  state: string
}

// The engine's `pause` command parks a script in a 'paused' state, but a timed
// pause is just part of running — only a genuine wait (matchwait/waitfor) is
// worth flagging distinctly. Map 'paused' → 'running' for the panel.
const scriptStateLabel = (state: string): string => (state === 'paused' ? 'running' : state)

// How often to ask Lich what's running. Lich has no push channel for this, so a
// poll is the only option; `;list` is instant and round-trip free of roundtime,
// and its reply is swallowed (see beginLichListAtom), so this is invisible.
const LICH_LIST_POLL_MS = 10_000

const FK_ORDER = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12']

export function ScriptsPanel({
  send,
  echo,
  connected,
  charName,
}: {
  send: (cmd: string) => void
  echo: (cmd: string) => void
  connected: boolean
  charName: string
}) {
  const [quick, setQuick] = useState<QuickAction[]>([])
  const [running, setRunning] = useState<ScriptStatus[]>([])
  const [fkeys, setFkeys] = useState<Record<string, string>>({})
  const lich = useAtomValue(lichScriptsAtom)
  const beginLichList = useSetAtom(beginLichListAtom)

  const pollLich = useCallback(() => {
    if (!connected) return
    beginLichList(true)
    send(';list')
  }, [connected, beginLichList, send])

  // Quick buttons and function keys are both per-character, and both editable
  // mid-session in Settings → Hotkeys.
  useEffect(() => {
    const load = () =>
      window.dr.settings.getChar(charName).then(c => {
        setQuick(c.quickActions || [])
        setFkeys(c.functionKeys || {})
      })
    void load()
    window.addEventListener('settings:saved', load)
    return () => window.removeEventListener('settings:saved', load)
  }, [charName])

  useEffect(() => {
    void window.dr.script.running().then(setRunning)
    return window.dr.script.onStatus((s: ScriptStatus) => {
      setRunning(prev => {
        const rest = prev.filter(p => p.id !== s.id)
        return s.state === 'stopped' ? rest : [...rest, s]
      })
    })
  }, [])

  useEffect(() => {
    if (!connected) return
    pollLich()
    const id = window.setInterval(pollLich, LICH_LIST_POLL_MS)
    return () => window.clearInterval(id)
  }, [connected, pollLich])

  const runQuick = (a: QuickAction) => {
    const cmd = quickActionCommand(a)
    if (!cmd) return
    echo(cmd)
    send(cmd)
  }

  const fkeyList = FK_ORDER.map(key => ({ key, cmd: fkeys[key]?.trim() ?? '' })).filter(f => f.cmd)

  // Lich confirms a kill in its own time, and the next scheduled poll can be ten
  // seconds out — long enough for the row to look stuck. Re-ask shortly after.
  const killLich = (cmd: string) => {
    echo(cmd)
    send(cmd)
    window.setTimeout(pollLich, 600)
  }

  const activeCount = running.length + lich.length
  const stopAll = () => {
    void window.dr.script.stop()
    if (lich.length > 0) killLich(';kill all')
  }

  return (
    <div className="lich-panel script-panel">
      {(quick.length > 0 || fkeyList.length > 0) && (
        <div className="quick-grid">
          {quick.map(a => (
            <button key={a.id} className={'quick-btn quick-btn-' + a.kind} onClick={() => runQuick(a)} data-tooltip={quickActionCommand(a)}>
              {quickActionLabel(a)}
            </button>
          ))}
          {fkeyList.map(f => (
            <button
              key={f.key}
              className="quick-btn quick-btn-fkey"
              onClick={() => {
                echo(f.cmd)
                send(f.cmd)
              }}
              data-tooltip={f.cmd}
            >
              <span className="quick-fkey">{f.key}</span>
              {f.cmd}
            </button>
          ))}
        </div>
      )}

      <div className="lich-panel-status">
        <span>{activeCount === 0 ? 'Nothing running' : `${activeCount} active`}</span>
        {activeCount > 0 && (
          <button className="script-stopall" onClick={stopAll}>
            Stop all
          </button>
        )}
        <button className="script-refresh" onClick={pollLich} aria-label="Refresh the script list" data-tooltip="Ask Lich what's running">
          ⟳
        </button>
      </div>

      {running.map(r => (
        <div key={`cmd:${r.id}`} className="script-row script-row-running">
          <span className="script-badge script-badge-cmd">.cmd</span>
          <span className="script-name">{r.name}</span>
          <span className="script-state">{scriptStateLabel(r.state)}</span>
          <button className="script-stop-btn" onClick={() => window.dr.script.stop(r.id)} aria-label={`Stop ${r.name}`} data-tooltip="Stop">
            ■
          </button>
        </div>
      ))}

      {lich.map(s => (
        <div key={`lich:${s.name}`} className="script-row script-row-running">
          <span className="script-badge script-badge-lich">lich</span>
          <span className="script-name">{s.name}</span>
          <span className="script-state">{s.paused ? 'paused' : 'running'}</span>
          <button
            className="script-stop-btn"
            onClick={() => killLich(`;kill ${s.name}`)}
            aria-label={`Stop ${s.name}`}
            data-tooltip={`;kill ${s.name}`}
          >
            ■
          </button>
        </div>
      ))}

      {activeCount === 0 && quick.length === 0 && fkeyList.length === 0 && (
        <div className="lich-panel-empty">Nothing running. Add quick buttons in Settings → Hotkeys.</div>
      )}
    </div>
  )
}
