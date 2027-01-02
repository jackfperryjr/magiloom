import { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react'
import { useStore, useSetAtom, useAtomValue } from 'jotai'
import { useGameConnection } from '../../hooks/useGameConnection'
import { useIsMobile } from '../../hooks/useIsMobile'
import { isInstalledApp, openControlTab } from '../../lib/controlWindow'
import { useAutomapper } from '../../hooks/useAutomapper'
import { useAmbientAudio } from '../../hooks/useAmbientAudio'
import { GameOutput, setHighlights, setSendFn, setOutputBuffer, setPlayerName, setDisabledClasses } from '../game/GameOutput'
import { MaintenanceStrip } from '../ui/MaintenanceBanner'
import { CommandInput, StatusBar, HudBar, CharacterBar } from '../game'
import { AmbientOverlay } from '../game/AmbientOverlay'
import { DeathCard } from '../game/DeathCard'
import { HighlightsModal } from '../ui/HighlightsModal'
import { NotificationCenter } from '../ui/Notifications'
import { ActionPromptCenter } from '../ui/ActionPrompt'
import { PanelSidebar, panelLabel, type PanelId, type PanelPopout } from './PanelSidebar'
import { ErrorBoundary } from '../ui/ErrorBoundary'
import {
  RoomPanel,
  SpellsPanel,
  ExperiencePanel,
  ConversationPanel,
  ThoughtsPanel,
  InventoryPanel,
  CombatPanel,
  AtmoPanel,
  DeathsPanel,
  ConnectionsPanel,
  WealthPanel,
} from './PanelContent'
import { MessagesPanel } from './MessagesPanel'
import { useMessaging } from '../../hooks/useMessaging'
import { useSessionSnapshot } from '../../hooks/useSessionSnapshot'
import { useAutoReconnect } from '../../hooks/useAutoReconnect'
import { MapPanel } from '../map/MapPanel'
import { CalendarPanel } from './CalendarPanel'
import { BodyPanel, BodyFull } from '../game/BodyPanel'
import { ItemManager } from '../game/ItemManager'
import { HoldingsWindow } from '../game/HoldingsWindow'
import { useHoldingsSync } from '../../hooks/useHoldingsSync'
import { MapFull } from '../map/MapOverlay'
import {
  echoCommandAtom,
  beginSilentExpAtom,
  appendSystemLineAtom,
  tickAtom,
  beginSilentSkySeedAtom,
  endSilentSkySeedAtom,
  serverWeatherSeenAtom,
  combatLinesAtom,
  atmoLinesAtom,
  convLinesAtom,
  thoughtLinesAtom,
  deathsAtom,
  inventoryLinesAtom,
  verbRawAtom,
  beginVerbCapture,
  endVerbCapture,
  avatarsAtom,
  avatarCropsAtom,
  appearanceAtom,
  selfNameAtom,
  resetSessionAtom,
  injuryModeAtom,
  bodyTextModeAtom,
  classStatesAtom,
  disabledClassesAtom,
  setGagSubRules,
  logonLinesAtom,
  appendLogonAtom,
} from '../../store/game'
import { DEFAULT_HIGHLIGHTS, type Highlight } from '../../lib/themes'
import { loadCharAppearance } from '../../lib/charSettings'
import { GlobalTooltip } from '../ui/GlobalTooltip'
import { ScriptsPanel } from './ScriptsPanel'
import { ColResize } from './ColResize'
import { setDebugLogging } from '../../lib/debugLog'

// The in-game screen: game output, side panels, character bar and command line,
// with the dialogs opened from them.

// Raw Lich process chatter, untagged. Main/server now prefixes everything Lich prints
// with '[lich]', but a client can be talking to an older server build, so keep matching
// the lines themselves: the detachable-client listen/attach/disconnect notices, the
// launch command line, and the session descriptor Lich writes (path + its JSON body).
const RAW_LICH_CHATTER = /^(?:--- Lich:|Launching Lich\b|writing session descriptor\b|\{"name":)/

function renderPanel(id: PanelId) {
  switch (id) {
    case 'room':
      return <RoomPanel />
    case 'sky':
      return <CalendarPanel />
    case 'spells':
      return <SpellsPanel />
    case 'experience':
      return <ExperiencePanel />
    case 'combat':
      return <CombatPanel />
    case 'atmo':
      return <AtmoPanel />
    case 'conversation':
      return <ConversationPanel />
    case 'thoughts':
      return <ThoughtsPanel />
    case 'messages':
      return <MessagesPanel />
    case 'inventory':
      return <InventoryPanel />
    case 'wealth':
      return <WealthPanel />
    case 'deaths':
      return <DeathsPanel />
    case 'connections':
      return <ConnectionsPanel />
    default:
      return null
  }
}

const MissionControl = lazy(() => import('../control/MissionControl').then(m => ({ default: m.MissionControl })))

export function GameLayout({
  charName,
  accountName,
  watching,
  resumed,
  loginOpen,
  onLeaveWatch,
  onViewSession,
  onOpenSettings,
  onRequestConnect,
  onSwitchCharacter,
  updateSlot,
}: {
  charName: string
  accountName: string
  watching: boolean
  resumed: boolean
  loginOpen: boolean
  onLeaveWatch: () => void
  onViewSession: (s: WatchSession) => void
  onOpenSettings: () => void
  onRequestConnect: () => void
  onSwitchCharacter: () => void
  updateSlot: React.ReactNode
}) {
  // Automapper: records rooms into the shared world map (movement is captured
  // universally via dr.game.onSent inside the hook).
  const automap = useAutomapper()
  useHoldingsSync(charName, accountName)
  // Procedural ambient sound, driven by the same weather/room state AmbientOverlay
  // paints. Opens no AudioContext at all until something actually wants to sound.
  useAmbientAudio()
  const isMobile = useIsMobile()
  const { status, disconnect, send } = useGameConnection(charName, loginOpen)
  // Sign back in on our own when the connection drops and nobody here dropped it.
  useAutoReconnect(charName, accountName, watching || loginOpen)
  // Carry room/exp/hands across a reload. The game announces those once, on
  // change, so a session resumed mid-hunt would otherwise show nothing until the
  // character next moves. See lib/sessionSnapshot.ts.
  useSessionSnapshot(charName, resumed)
  // App-level messaging subscription (web): keeps contacts/threads/unread live whether
  // or not the Messages panel is open. Inert on desktop until it grows a msg transport.
  useMessaging(charName, status === 'connected')
  // Give the walker the game send fn (walk steps flow through the same path the
  // mapper observes, so click-walking also confirms/records arcs).
  useEffect(() => {
    automap.provideSend(send)
  }, [automap, send])
  // Wipe all per-character live state when the active character changes (a
  // character switch via the reconnect overlay keeps GameLayout mounted, so
  // nothing else clears the previous character's panels/room/vitals/profile).
  // Runs before the setSelfName effect below so selfName ends on the new name,
  // and skips the first mount so it never wipes the initial login's data.
  const resetSession = useSetAtom(resetSessionAtom)
  const prevCharRef = useRef<string | null>(null)
  useEffect(() => {
    const prev = prevCharRef.current
    prevCharRef.current = charName
    if (prev !== null && prev !== charName) resetSession()
  }, [charName, resetSession])
  // Register send fn for clickable links
  useEffect(() => {
    setSendFn(send)
  }, [send])
  // Register player name so the output can flag @mentions of this character
  const setSelfName = useSetAtom(selfNameAtom)
  useEffect(() => {
    setPlayerName(charName)
    setSelfName(charName)
  }, [charName, setSelfName])

  // Log this character's own connect/disconnect into the Connections panel feed.
  const appendLogon = useSetAtom(appendLogonAtom)
  const prevConnRef = useRef(status)
  useEffect(() => {
    const prev = prevConnRef.current
    prevConnRef.current = status
    if (status === 'connected' && prev !== 'connected') appendLogon({ kind: 'on', text: `${charName || 'You'} connected` })
    else if ((status === 'disconnected' || status === 'error') && prev === 'connected')
      appendLogon({ kind: 'off', text: `${charName || 'You'} disconnected` })
  }, [status, charName, appendLogon])

  // Verb autocomplete: load cached verbs, or silently sweep `VERB LIST a..z` once.
  const setVerbs = useSetAtom(verbRawAtom)
  const verbsVal = useAtomValue(verbRawAtom)
  const verbsRef = useRef<string[]>([])
  const verbSwept = useRef(false)
  useEffect(() => {
    verbsRef.current = verbsVal
  }, [verbsVal])
  useEffect(() => {
    if (status !== 'connected' || verbSwept.current) return
    verbSwept.current = true
    // The sweep takes a few seconds. If the connection drops or the character
    // changes partway, stop sending: the rest would land on whatever session is
    // live by then. An unfinished sweep runs again on the next connect.
    let cancelled = false
    const timers: number[] = []
    void window.dr.settings.getAll().then(s => {
      if (cancelled) return
      // Reuse the cache only if it's the newer raw format (marks "(info)" verbs);
      // an older stripped cache re-sweeps to upgrade.
      const cached = s.verbs ?? []
      if (cached.length > 0 && cached.some(v => /\(info\)/i.test(v))) {
        setVerbs(cached)
        return
      }
      beginVerbCapture()
      const letters = 'abcdefghijklmnopqrstuvwxyz'.split('')
      const settle = 1200 // let the session settle before spamming commands
      letters.forEach((l, i) => timers.push(window.setTimeout(() => send(`verb list ${l}`), settle + i * 150)))
      timers.push(
        window.setTimeout(
          () => {
            timers.length = 0
            endVerbCapture()
            // Only cache a healthy sweep; a stunted one retries on the next connect.
            if (verbsRef.current.length > 50) void window.dr.settings.patch({ verbs: verbsRef.current })
          },
          settle + letters.length * 150 + 2500,
        ),
      )
    })
    return () => {
      cancelled = true
      if (timers.length === 0) return
      timers.forEach(t => window.clearTimeout(t))
      endVerbCapture()
      verbSwept.current = false
    }
  }, [status, send, setVerbs])
  const echoCommand = useSetAtom(echoCommandAtom)
  const beginSilentExp = useSetAtom(beginSilentExpAtom)
  const beginSilentSkySeed = useSetAtom(beginSilentSkySeedAtom)
  const endSilentSkySeed = useSetAtom(endSilentSkySeedAtom)
  const setTick = useSetAtom(tickAtom)

  const setCombat = useSetAtom(combatLinesAtom)
  const setAtmo = useSetAtom(atmoLinesAtom)
  const setConv = useSetAtom(convLinesAtom)
  const setThoughts = useSetAtom(thoughtLinesAtom)
  const setDeaths = useSetAtom(deathsAtom)
  const setLogon = useSetAtom(logonLinesAtom)
  const setInventory = useSetAtom(inventoryLinesAtom)
  const setAvatars = useSetAtom(avatarsAtom)
  const setAvatarCrops = useSetAtom(avatarCropsAtom)
  const setAppearance = useSetAtom(appearanceAtom)
  const setInjuryMode = useSetAtom(injuryModeAtom)
  const setBodyTextMode = useSetAtom(bodyTextModeAtom)
  const setClassStates = useSetAtom(classStatesAtom)
  const disabledClasses = useAtomValue(disabledClassesAtom)

  // Push a character's highlight set to the renderer (colors) AND the store's
  // gag/sub engine (the action gag/sub subset), so both stay in sync on every
  // load/save. Class gating for gag/sub is applied live in dispatch.
  const applyHighlightRules = useCallback((hls: Highlight[]) => {
    setHighlights(hls)
    setGagSubRules(
      hls
        .filter(h => h.action === 'gag' || h.action === 'sub')
        .map(h => ({
          pattern: h.pattern,
          isRegex: h.isRegex,
          action: h.action as 'gag' | 'sub',
          replace: h.replace,
          enabled: h.enabled,
          class: h.class,
        })),
    )
  }, [])

  const getClearFn = (id: PanelId): (() => void) | undefined => {
    switch (id) {
      case 'combat':
        return () => setCombat([])
      case 'atmo':
        return () => setAtmo([])
      case 'conversation':
        return () => setConv([])
      case 'thoughts':
        return () => setThoughts([])
      case 'deaths':
        return () => setDeaths([])
      case 'connections':
        return () => setLogon([])
      case 'inventory':
        return () => setInventory([])
      default:
        return undefined
    }
  }

  useEffect(() => {
    setTick(Date.now()) // so the first second reads a real clock, not 0
    const id = window.setInterval(() => setTick(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [setTick])

  // Silent exp seed: one EXP a few seconds after connecting, so the panel starts
  // the session filled in rather than blank until the player asks. beginSilentExp
  // marks the batch so the report text is suppressed from the game output.
  //
  // Seeded at 8 s to stay clear of the verb sweep, the one other thing capturing
  // main-stream lines just after login.
  //
  // Then every five minutes. Skills don't need it — they push themselves live —
  // but rested exp, circle and overall mindstate exist solely in the report text,
  // so without a refresh they hold whatever the last EXP said, which before this
  // meant "whenever a Lich script happened to send one". DR declares an
  // `exp rexp` component that would make rested exp a live push and then only
  // ever sends it EMPTY; announcing dialog support at login (see
  // game-connection.ts) didn't change that. Until something does, the poll is the
  // only Lich-free way these three stay current. An EXP costs no roundtime and
  // its report is suppressed from the output.
  useEffect(() => {
    if (status !== 'connected') return
    const poll = (): void => {
      beginSilentExp()
      send('exp')
    }
    const seed = window.setTimeout(poll, 8_000)
    const id = window.setInterval(poll, 5 * 60_000)
    return () => {
      window.clearTimeout(seed)
      window.clearInterval(id)
    }
  }, [status, send, beginSilentExp])

  // Ambient seed: on connect, silently fetch `weather` (current precipitation) and
  // `time` (calibrates the deterministic day/night clock) once. Both are RT-free;
  // their report lines are suppressed from the main output during the seed window.
  const skySeeded = useRef(false)
  useEffect(() => {
    if (status !== 'connected') {
      skySeeded.current = false
      endSilentSkySeed()
      return
    }
    if (skySeeded.current) return
    skySeeded.current = true
    // Two commands, so two replies to swallow. The store closes the silent window
    // as each reply is recognized — there is deliberately no timer to close it (see
    // beginSilentSkySeedAtom): a timeout raced the round trip on web and lost
    // outright on a backgrounded phone, which is how the seed started leaking.
    const seed = window.setTimeout(() => {
      beginSilentSkySeed(2)
      send('weather')
      send('time')
    }, 1500)
    return () => window.clearTimeout(seed)
  }, [status, send, beginSilentSkySeed, endSilentSkySeed])

  // Poll `weather` every minute so the overlay self-heals if an ambient transition
  // message was missed (e.g. it was already snowing when you stepped outdoors). RT-
  // free; the report is fetched silently and suppressed from the main output.
  // Stands down for the rest of the session once the server sends its own weather
  // snapshot (<drWeather>), which keeps the sky current without being asked.
  // Settings → Ambient → Weather check turns the poll off (the connect seed above
  // still runs once).
  const serverWeather = useAtomValue(serverWeatherSeenAtom)
  const [weatherPoll, setWeatherPoll] = useState(true)
  useEffect(() => {
    const load = (): void => {
      void window.dr.settings.getAll().then(s => setWeatherPoll(s.ambientWeatherPoll !== false))
    }
    load()
    window.addEventListener('settings:saved', load)
    return () => window.removeEventListener('settings:saved', load)
  }, [])
  useEffect(() => {
    if (status !== 'connected' || serverWeather || !weatherPoll) return
    const id = window.setInterval(() => {
      beginSilentSkySeed(1)
      send('weather')
    }, 60_000)
    return () => window.clearInterval(id)
  }, [status, serverWeather, weatherPoll, send, beginSilentSkySeed])

  const [showHighlights, setShowHighlights] = useState(false)
  const [showItems, setShowItems] = useState(false)
  const [showHoldings, setShowHoldings] = useState(false)
  // Mission control: a tab of its own on a computer, over the game on a phone or in
  // the installed app (where going to another page would drop this connection).
  const [showControl, setShowControl] = useState(false)
  const atoms = useStore()
  const openControl = () => {
    if (isMobile || isInstalledApp()) setShowControl(true)
    else openControlTab(atoms.get(appearanceAtom))
  }
  const [sidebarWidth, setSidebarWidth] = useState<number | null>(null)
  const [functionKeys, setFunctionKeys] = useState<Record<string, string>>({})
  const appendSystemLine = useSetAtom(appendSystemLineAtom)
  const mainAreaRef = useRef<HTMLDivElement>(null)

  // Load global settings (avatars / buffer) on mount. Function keys and
  // highlights are per-character (loaded in the charName effect below); appearance
  // is per-character too and applied further down.
  useEffect(() => {
    void window.dr.settings.getAll().then(s => {
      // Seed the last-used character's appearance before any character is active.
      // Only the atom is set here — AppInner is what applies it to the document.
      const lastChar = s.accounts?.find(a => a.name === s.lastAccount)?.lastCharacter
      if (lastChar) void loadCharAppearance(lastChar).then(a => setAppearance(a))
      if (s.outputBufferSize) setOutputBuffer(s.outputBufferSize)
      setDebugLogging(s.debugLogging === true)
      if (s.avatars) setAvatars(s.avatars)
      if (s.avatarCrops) setAvatarCrops(s.avatarCrops)
      // Body panel view prefs — seeded before connect so the injury request that
      // fires on connect asks for the view the player last chose.
      if (typeof s.injuryMode === 'number' && s.injuryMode >= 0 && s.injuryMode <= 5) setInjuryMode(s.injuryMode)
      if (typeof s.bodyTextMode === 'boolean') setBodyTextMode(s.bodyTextMode)
      // Seed the global default highlight set once; per-character loading reads it
      // as the fallback for characters that haven't customised their highlights.
      if (!s.highlights || s.highlights.length === 0) {
        void window.dr.settings.patch({ highlights: DEFAULT_HIGHLIGHTS })
      }
    })
    void window.dr.lich.detectPath().then(() => {})
  }, [setAppearance, setAvatars, setAvatarCrops, setInjuryMode, setBodyTextMode]) // setters: stable, so this still runs once

  // Per-character function keys + highlights (fall back to globals). Reloads on
  // character switch so each character keeps its own set.
  useEffect(() => {
    void window.dr.settings.getChar(charName).then(c => {
      setFunctionKeys(c.functionKeys || {})
      applyHighlightRules((c.highlights && c.highlights.length > 0 ? c.highlights : DEFAULT_HIGHLIGHTS) as Highlight[])
      setClassStates(c.classes || {})
    })
  }, [charName, setClassStates, applyHighlightRules])

  // Mirror the disabled-class set into GameOutput's matcher (highlights) whenever
  // it changes — the aliases/triggers matchers read it via useGameConnection.
  useEffect(() => {
    setDisabledClasses(disabledClasses)
  }, [disabledClasses])

  // Load this character's appearance (theme / font / density / timestamps),
  // reloading whenever the active character changes. A character with nothing
  // saved falls back to app defaults. AppInner applies it.
  useEffect(() => {
    if (!charName) return
    let cancelled = false
    void loadCharAppearance(charName).then(a => {
      if (!cancelled) setAppearance(a)
    })
    return () => {
      cancelled = true
    }
  }, [charName, setAppearance])

  // Route the main-process Lich/client diagnostic log (SGE auth, Lich manager,
  // connection, script errors) into the main game panel as dim system notices —
  // the dedicated Lich log side panel has been retired.
  useEffect(() => {
    const unsub = window.dr.lich.onLog((line: string) => {
      const l = line.trimEnd()
      // Connection-plumbing chatter ([sge] auth steps, [game] connect/disconnect,
      // [lich] proxy status and raw Lich process output) is noise in the game panel —
      // drop it. Genuinely useful notices ([error], [script], …) still flow through.
      if (l && !/^\[(?:sge|game|lich|lichlog|stderr)\]/.test(l) && !RAW_LICH_CHATTER.test(l)) appendSystemLine(l)
    })
    return () => unsub()
  }, [appendSystemLine])

  // Function key hotkeys — re-register whenever bindings change
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!/^F\d{1,2}$/.test(e.key)) return
      const cmd = functionKeys[e.key]?.trim()
      if (!cmd) return
      e.preventDefault()
      echoCommand(cmd)
      send(cmd)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [functionKeys, send, echoCommand])

  // Reload this character's function keys whenever settings are saved mid-session
  useEffect(() => {
    const onSaved = () => {
      void window.dr.settings.getChar(charName).then(c => {
        setFunctionKeys(c.functionKeys || {})
        setClassStates(c.classes || {})
      })
    }
    window.addEventListener('settings:saved', onSaved)
    return () => window.removeEventListener('settings:saved', onSaved)
  }, [charName, setClassStates])

  const handleHighlightsClose = () => {
    setShowHighlights(false)
    void window.dr.settings.getChar(charName).then(c => {
      applyHighlightRules((c.highlights ?? []) as Highlight[])
      setClassStates(c.classes || {})
    })
  }

  // The map panel is injected here (not in the module-level renderPanel) so it can
  // receive layout-local handlers: click-to-walk and the pop-out toggle.
  const renderPanelInner = useCallback(
    (id: PanelId) => {
      if (id === 'map') return <MapPanel onNodeClick={automap.walkTo} onStopWalk={automap.stopWalk} />
      if (id === 'body') return <BodyPanel />
      if (id === 'inventory') return <InventoryPanel onManage={() => setShowItems(true)} onAccount={() => setShowHoldings(true)} />
      // Scripts needs the live command path (quick buttons, `;list`, `;kill`), which
      // only exists inside the layout — same reason as the map/body panels above.
      if (id === 'scripts') return <ScriptsPanel send={send} echo={echoCommand} connected={status === 'connected'} charName={charName} />
      return renderPanel(id)
    },
    [automap, send, echoCommand, status, charName],
  )
  // Each panel crashes on its own: a bad line that breaks one panel leaves the
  // game output and every other panel running.
  const renderPanelWithLich = useCallback(
    (id: PanelId) => (
      <ErrorBoundary name={panelLabel(id)} variant="panel">
        {renderPanelInner(id)}
      </ErrorBoundary>
    ),
    [renderPanelInner],
  )

  // Panels whose pop-out is a bigger view rather than the panel itself: the whole
  // world map, and the large figure. Everything else pops out as-is.
  const renderPopout = useCallback(
    (id: PanelId): PanelPopout | null => {
      if (id === 'map')
        return {
          node: (
            <ErrorBoundary name="Map" variant="panel">
              <MapFull onWalkTo={automap.walkTo} onStopWalk={automap.stopWalk} />
            </ErrorBoundary>
          ),
          width: 1100,
          height: 800,
        }
      if (id === 'body')
        return {
          node: (
            <ErrorBoundary name="Body" variant="panel">
              <BodyFull />
            </ErrorBoundary>
          ),
          width: 480,
          height: 720,
        }
      return null
    },
    [automap],
  )

  const handleColDrag = useCallback((dx: number) => {
    const el = mainAreaRef.current
    if (!el) return
    const total = el.clientWidth
    setSidebarWidth(w => {
      const current = w ?? Math.round(total / 3)
      return Math.max(160, Math.min(total - 300, current - dx))
    })
  }, [])

  return (
    // Colour drains out of the whole client while it isn't attached to the game,
    // so a dead session reads as dead at a glance instead of looking like a live
    // one that stopped talking. It fades back in as the connection comes up,
    // which also covers the connecting state on the way in.
    <div className={status === 'connected' ? 'app-shell' : 'app-shell app-shell-idle'}>
      {/* Web: a scheduled server restart (Lich bump), with a countdown. Inside the
          shell's flex column so it takes space instead of covering the status bar. */}
      <MaintenanceStrip />
      <StatusBar updateSlot={updateSlot} charName={charName} />
      <div className="main-area" ref={mainAreaRef}>
        <div className="game-col">
          {/* Clicking the output puts the caret back in the command line, a mouse
              shortcut for what a keyboard user already has (focus stays there). */}
          {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- mouse shortcut; keyboard focus never leaves the command line */}
          <main
            className="game-output-wrap"
            onClick={() => {
              if (window.getSelection()?.toString()) return
              document.querySelector<HTMLInputElement>('.command-input')?.focus()
            }}
          >
            <ErrorBoundary name="Game output" variant="panel">
              <GameOutput />
            </ErrorBoundary>
            <ErrorBoundary name="Weather" variant="panel">
              <AmbientOverlay />
            </ErrorBoundary>
            <ErrorBoundary name="Death card" variant="panel">
              <DeathCard />
            </ErrorBoundary>
          </main>
          <footer className="bottom-bar">
            <HudBar status={status} />
          </footer>
        </div>
        <ColResize onDrag={handleColDrag} />
        <PanelSidebar
          renderPanel={renderPanelWithLich}
          renderPopout={renderPopout}
          getClearFn={getClearFn}
          sidebarWidth={sidebarWidth}
          charName={charName}
        />
      </div>
      {/* Full-width bottom row: character bar (left) + command line (fills, status icons on its right). */}
      <div className={'command-row' + (isMobile ? ' command-row-mobile' : '')}>
        {(() => {
          const bar = (
            <CharacterBar
              charName={charName}
              accountName={accountName}
              status={status}
              watching={watching}
              onLeaveWatch={onLeaveWatch}
              onViewSession={onViewSession}
              onHighlights={() => setShowHighlights(true)}
              onHoldings={() => setShowHoldings(true)}
              onControl={window.dr.control ? openControl : undefined}
              onSettings={onOpenSettings}
              onDisconnect={disconnect}
              onConnect={onRequestConnect}
              onSwitchCharacter={onSwitchCharacter}
            />
          )
          // Mobile: dock the avatar/menu inside the command input as one bar.
          // Desktop: character bar and command input sit side by side.
          return isMobile ? (
            <CommandInput onSend={send} onEcho={echoCommand} functionKeys={functionKeys} status={status} leading={bar} />
          ) : (
            <>
              {bar}
              <CommandInput onSend={send} onEcho={echoCommand} functionKeys={functionKeys} status={status} />
            </>
          )
        })()}
      </div>
      {showHighlights && (
        <ErrorBoundary name="Highlights" variant="modal" onClose={handleHighlightsClose}>
          <HighlightsModal onClose={handleHighlightsClose} charName={charName} />
        </ErrorBoundary>
      )}
      {showItems && (
        <ErrorBoundary name="Item manager" variant="modal" onClose={() => setShowItems(false)}>
          <ItemManager onClose={() => setShowItems(false)} />
        </ErrorBoundary>
      )}
      {showHoldings && (
        <ErrorBoundary name="Holdings" variant="modal" onClose={() => setShowHoldings(false)}>
          <HoldingsWindow charName={charName} onClose={() => setShowHoldings(false)} />
        </ErrorBoundary>
      )}
      {showControl && (
        <ErrorBoundary name="Mission control" variant="modal" onClose={() => setShowControl(false)}>
          <Suspense fallback={null}>
            <MissionControl onClose={() => setShowControl(false)} />
          </Suspense>
        </ErrorBoundary>
      )}
      <ErrorBoundary name="Notifications" variant="panel">
        <NotificationCenter charName={charName} status={status} />
      </ErrorBoundary>
      <ErrorBoundary name="Action prompts" variant="panel">
        <ActionPromptCenter status={status} />
      </ErrorBoundary>
      <GlobalTooltip />
    </div>
  )
}
