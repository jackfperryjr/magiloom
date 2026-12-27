import { useEffect, useCallback, useRef } from 'react'
import { useSetAtom, useAtom, useAtomValue } from 'jotai'
import { parseLine, resetParser } from '../lib/sge-parser'
import {
  connectionStatusAtom,
  dispatchGameEventAtom,
  appendDisconnectNoticeAtom,
  lastDropAtom,
  appendScriptOutputAtom,
  echoCommandAtom,
  linkModeAtom,
  broadcastReceiveAtom,
  classStatesAtom,
  disabledClassesAtom,
  injuryModeAtom,
} from '../store/game'
import { expandAlias, matchTriggers, substituteVars, type Alias, type Trigger } from '../lib/automation'
import { injuryModeCommand } from '../lib/injuries'
import { classifyDrop, reconnectBudget } from '../lib/disconnect'
import { noteReplay } from '../lib/actionPrompt'

// How long after connect to ask the game which injury view to report. The login
// burst has to settle first, or the request lands before the game will answer it.
const INJURY_REQUEST_DELAY_MS = 1200

// Ignore a repeat firing of the same trigger command within this window, so a
// trigger whose command re-produces its own matching line can't storm the game.
const TRIGGER_COOLDOWN_MS = 500

// `loginOpen`: the connect / switch-character overlay is up. A drop while it is
// belongs to the login it's running, not to the game (see lib/disconnect).
export function useGameConnection(charName = '', loginOpen = false) {
  const [status, setStatus] = useAtom(connectionStatusAtom)
  const dispatch = useSetAtom(dispatchGameEventAtom)
  const appendDisconnectNotice = useSetAtom(appendDisconnectNoticeAtom)
  const setLastDrop = useSetAtom(lastDropAtom)
  // What classifyDrop needs to know at the moment a drop is reported. All refs: the
  // game listeners below are registered once and must read the current values.
  const liveRef = useRef(false) // a connection is up, so a drop is a real one
  const userDropRef = useRef(false) // Disconnect was chosen in this window
  const viaLichRef = useRef(false)
  const lastSentRef = useRef({ cmd: '', at: 0 })
  const loginOpenRef = useRef(loginOpen)
  useEffect(() => {
    loginOpenRef.current = loginOpen
  }, [loginOpen])
  const appendScriptOutput = useSetAtom(appendScriptOutputAtom)
  const echoCommand = useSetAtom(echoCommandAtom)
  const linkMode = useAtomValue(linkModeAtom)
  const receive = useAtomValue(broadcastReceiveAtom)
  const disabledClasses = useAtomValue(disabledClassesAtom)
  const classStates = useAtomValue(classStatesAtom)
  const setClassStates = useSetAtom(classStatesAtom)

  // Aliases/triggers live in refs so the stable send/onData callbacks always see
  // the latest rules without re-subscribing the game listeners.
  const aliasesRef = useRef<Alias[]>([])
  const triggersRef = useRef<Trigger[]>([])
  const varsRef = useRef<Record<string, string>>({})
  const cooldownRef = useRef<Map<string, number>>(new Map())
  // Link mode lives in a ref so `send` stays a stable callback (it changes what
  // typing does, but must not re-subscribe the game listeners).
  const linkRef = useRef(linkMode)
  useEffect(() => {
    linkRef.current = linkMode
  }, [linkMode])
  // Disabled classes + current class-state map in refs, same reason.
  const disabledRef = useRef(disabledClasses)
  useEffect(() => {
    disabledRef.current = disabledClasses
  }, [disabledClasses])
  const classStatesRef = useRef(classStates)
  useEffect(() => {
    classStatesRef.current = classStates
  }, [classStates])
  // Same for the injury view — read at connect time, not a listener dependency.
  const injuryMode = useAtomValue(injuryModeAtom)
  const injuryModeRef = useRef(injuryMode)
  useEffect(() => {
    injuryModeRef.current = injuryMode
  }, [injuryMode])
  // Push this window's receive opt-in down to the main-process bus.
  useEffect(() => {
    void window.dr.broadcast.setReceive(receive)
  }, [receive])

  // Toggle a Genie-style class on/off and persist it for this character.
  const applyClassCommand = useCallback(
    (name: string, action: 'on' | 'off' | 'toggle') => {
      const prev = classStatesRef.current
      const isOn = prev[name] !== false
      const next = action === 'toggle' ? !isOn : action === 'on'
      const map = { ...prev, [name]: next }
      setClassStates(map)
      if (charName) void window.dr.settings.patchChar(charName, { classes: map })
    },
    [charName, setClassStates],
  )

  // Named global variables (#var), per character. Set via the `#var` command and
  // substituted (%name) into every sent command below.
  const applyVarCommand = useCallback(
    (rest: string, unset: boolean) => {
      const arg = rest.trim()
      const persist = (map: Record<string, string>) => {
        varsRef.current = map
        if (charName) void window.dr.settings.patchChar(charName, { vars: map })
      }
      if (unset) {
        const name = arg.split(/\s+/)[0]
        if (name && Object.prototype.hasOwnProperty.call(varsRef.current, name)) {
          const map = { ...varsRef.current }
          delete map[name]
          persist(map)
          appendScriptOutput(`[var] %${name} removed`)
        }
        return
      }
      if (!arg) {
        const entries = Object.entries(varsRef.current)
        appendScriptOutput(entries.length ? entries.map(([k, v]) => `%${k} = ${v}`).join('\n') : '[var] no variables set')
        return
      }
      const sp = arg.search(/\s/)
      const name = (sp === -1 ? arg : arg.slice(0, sp)).replace(/^%/, '')
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        appendScriptOutput(`[var] invalid name "${name}"`)
        return
      }
      if (sp === -1) {
        appendScriptOutput(`%${name} = ${varsRef.current[name] ?? '(unset)'}`)
        return
      }
      const value = arg.slice(sp + 1).trim()
      persist({ ...varsRef.current, [name]: value })
      appendScriptOutput(`[var] %${name} = ${value}`)
    },
    [charName, appendScriptOutput],
  )

  // Load this character's automation rules (per-character, falling back to
  // globals), reloading on character switch and whenever settings are saved.
  useEffect(() => {
    const load = () =>
      window.dr.settings.getChar(charName).then(c => {
        aliasesRef.current = c.aliases ?? []
        triggersRef.current = c.triggers ?? []
        varsRef.current = c.vars ?? {}
      })
    void load()
    window.addEventListener('settings:saved', load)
    return () => window.removeEventListener('settings:saved', load)
  }, [charName])

  useEffect(() => {
    const unsub = window.dr.script.onOutput((line: string) => appendScriptOutput(line))
    return unsub
  }, [appendScriptOutput])

  const disconnect = useCallback(() => {
    userDropRef.current = true
    return window.dr.game.disconnect()
  }, [])

  // Local execution of one command: expand aliases, then route. A leading '.'
  // runs a native .cmd script ('.kill'/'.stop' halts all); everything else goes
  // to the game. This is the shared core — it never broadcasts, so triggers and
  // received broadcasts can reuse it without looping.
  const runLocal = useCallback(
    (cmd: string) => {
      // Client-side class control: `#class <name> [on|off|toggle]` (default toggle).
      // Never reaches the game.
      const cm = cmd.trim().match(/^#class\s+(\S+)\s*(on|off|toggle)?$/i)
      if (cm) {
        applyClassCommand(cm[1]!.toLowerCase(), (cm[2]?.toLowerCase() as 'on' | 'off' | 'toggle') ?? 'toggle')
        return
      }

      // Client-side variables: `#var [name [value]]`, `#unvar name`. Never sent.
      const vm = cmd.trim().match(/^#(unvar|var)\b\s*(.*)$/i)
      if (vm) {
        applyVarCommand(vm[2]!, vm[1]!.toLowerCase() === 'unvar')
        return
      }

      // Expand aliases (args %1..%9), then substitute named %vars, then route.
      const line = substituteVars(expandAlias(cmd, aliasesRef.current, disabledRef.current), varsRef.current)
      const t = line.trimStart()
      if (t.startsWith('.')) {
        const [name, ...args] = t.slice(1).trim().split(/\s+/)
        if (name === 'kill' || name === 'stop') void window.dr.script.stop()
        else if (name) void window.dr.script.run(name, args)
        return
      }
      void window.dr.game.send(line)
    },
    [applyClassCommand, applyVarCommand],
  )

  // Outbound chokepoint for USER input. Handles multi-boxing on top of runLocal:
  //   `// cmd` → run here AND broadcast to my other windows
  //   `/ cmd`  → broadcast to my other windows only (skip this one)
  //   link on  → every normal command also mirrors to my other windows
  // Peers only run it if they've opted in to receive (per-window setting).
  const send = useCallback(
    (cmd: string) => {
      // Someone is at the keyboard on a live session: automatic reconnects are earned
      // back (see ReconnectBudget for why a successful reconnect alone doesn't do it).
      if (liveRef.current) reconnectBudget.refill()
      const t = cmd.trimStart()
      if (t.startsWith('/')) {
        const all = t.startsWith('//') // '//' = include this window
        const body = t.replace(/^\/+\s*/, '')
        if (!body) return
        void window.dr.broadcast.send(body)
        if (all) runLocal(body)
        return
      }
      runLocal(cmd)
      if (linkRef.current) void window.dr.broadcast.send(cmd)
    },
    [runLocal],
  )

  // A command broadcast from one of my other windows: echo it here and run it
  // locally (never re-broadcast — runLocal, not send — or windows would loop).
  useEffect(() => {
    return window.dr.broadcast.onIncoming((cmd: string) => {
      echoCommand(cmd)
      runLocal(cmd)
    })
  }, [echoCommand, runLocal])

  // Inbound automation: fire matching triggers off each incoming game line.
  // Triggers run locally only (runLocal) so an auto-fire never storms peers.
  const runTriggers = useCallback(
    (raw: string) => {
      const trigs = triggersRef.current
      if (trigs.length === 0) return
      const lines = raw.replace(/<[^>]*>/g, '').split('\n')
      for (const l of lines) {
        const line = l.trim()
        if (!line) continue
        for (const cmd of matchTriggers(line, trigs, disabledRef.current)) {
          const now = Date.now()
          const last = cooldownRef.current.get(cmd) ?? 0
          if (now - last < TRIGGER_COOLDOWN_MS) continue
          cooldownRef.current.set(cmd, now)
          echoCommand(cmd) // show the auto-fired command like a normal echo
          runLocal(cmd)
        }
      }
    },
    [echoCommand, runLocal],
  )

  useEffect(() => {
    // The injury window reports one view at a time and the game won't volunteer
    // which; ask for the one the player picked, every time we connect.
    let injuryTimer = 0
    const requestInjuryView = (): void => {
      window.clearTimeout(injuryTimer)
      injuryTimer = window.setTimeout(() => window.dr.game.send(injuryModeCommand(injuryModeRef.current)), INJURY_REQUEST_DELAY_MS)
    }

    // When GameLayout mounts, we may have already connected (the connected
    // event fired before this hook ran). Ask for current status immediately.
    // A connection came up (or was already up when this mounted).
    const wentLive = (): void => {
      liveRef.current = true
      userDropRef.current = false
      // main/server record the login's Lich choice here on every connect.
      void window.dr.settings.getAll().then(s => {
        viaLichRef.current = !!s.connectWithLich
      })
    }

    // The connection is gone. Only the drop of a LIVE connection is marked in the
    // output and classified: an error is followed by its own 'disconnected', and a
    // connect attempt that never got through reports both too — none of those is a
    // second disconnect.
    const dropped = (error?: string): void => {
      if (!liveRef.current) return
      liveRef.current = false
      const reopened = window.dr.game.linkReopenedAt?.() ?? 0
      const drop = classifyDrop({
        userRequested: userDropRef.current,
        loginOpen: loginOpenRef.current,
        lastSent: lastSentRef.current.cmd,
        lastSentAgoMs: Date.now() - lastSentRef.current.at,
        error,
        linkReopenedAgoMs: reopened ? Date.now() - reopened : undefined,
        viaLich: viaLichRef.current,
      })
      userDropRef.current = false
      appendDisconnectNotice(drop.note)
      setLastDrop(prev => ({ seq: (prev?.seq ?? 0) + 1, ...drop }))
    }

    // When GameLayout mounts, we may have already connected (the connected
    // event fired before this hook ran). Ask for current status immediately.
    void window.dr.game.getStatus().then((s: string) => {
      if (s === 'connected') {
        wentLive()
        setStatus('connected')
        requestInjuryView()
      }
      if (s === 'disconnected') setStatus('disconnected')
    })

    const unsubs = [
      window.dr.game.onConnected(() => {
        wentLive()
        resetParser()
        setStatus('connected')
        requestInjuryView()
      }),
      window.dr.game.onDisconnected(() => {
        setStatus('disconnected')
        dropped()
      }),
      window.dr.game.onError((e: string) => {
        setStatus('error')
        dropped(e || 'unknown error')
      }),
      window.dr.game.onSent((cmd: string) => {
        lastSentRef.current = { cmd, at: Date.now() }
      }),
      window.dr.game.onData((raw: string, replayed?: boolean) => {
        if (replayed) noteReplay() // before dispatch: watchers skip these lines
        parseLine(raw).forEach(dispatch)
        if (!replayed) runTriggers(raw) // old lines must not send commands again
      }),
    ]
    return () => {
      window.clearTimeout(injuryTimer)
      unsubs.forEach(fn => fn())
    }
  }, [dispatch, setStatus, appendDisconnectNotice, setLastDrop, runTriggers])

  return { status, disconnect, send }
}
