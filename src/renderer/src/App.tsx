import { useState, useEffect, useRef } from 'react'
import { useLatest } from './hooks/useLatest'
import { Provider, useSetAtom, useAtomValue } from 'jotai'
import { WindowControls } from './components/game'
import { LoginFlow } from './components/ui/LoginFlow'
import { SettingsModal } from './components/ui/SettingsModal'
import { ScriptPopouts } from './components/ui/ScriptPopouts'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { signBackIn } from './hooks/useAutoReconnect'
import { appendSystemLineAtom, appearanceAtom, resetSessionAtom, connectionStatusAtom } from './store/game'
import { applyAppearance, DEFAULT_APPEARANCE } from './lib/charSettings'
import { startMemoryWatchdog } from './lib/memoryWatchdog'
import { GameLayout } from './components/layout/GameLayout'
import { ResumeSplash, UpdateIcon } from './components/ui/TitleBarIcons'

import './styles/global.css'

document.body.dataset.platform = window.dr.app.platform

/** The DR account `name` was last played on; the last-used account when unknown. */
function accountOf(s: Awaited<ReturnType<typeof window.dr.settings.getAll>>, name: string): string {
  const hit = name && s.accounts?.find(a => a.lastCharacter?.toLowerCase() === name.toLowerCase())
  return (hit ? hit.name : s.lastAccount) ?? ''
}

function AppInner() {
  const [inGame, setInGame] = useState(false)
  const [watching, setWatching] = useState(false) // viewing another device's session
  const [showReconnect, setShowReconnect] = useState(false)
  const [charName, setCharName] = useState('')
  const [accountName, setAccountName] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  // The login screen is always the default theme, whatever the character's own is:
  // it is built around its scene art and a translucent card, and a theme that
  // restyles the chrome wholesale (Dial-Up) comes out wrong on it. That covers the
  // reconnect overlay too — the theme lives on the document root, so the frosted
  // game behind the card goes default along with it until the card closes. Font
  // and density still follow the character.
  //
  // This is the one place the appearance atom reaches the document. showSettings is
  // a dependency so closing Settings — which previews themes live — puts back
  // whichever of the two belongs here.
  const appearance = useAtomValue(appearanceAtom)
  const loginShowing = !inGame || showReconnect
  useEffect(() => {
    applyAppearance(loginShowing ? { ...appearance, theme: DEFAULT_APPEARANCE.theme, themeMode: DEFAULT_APPEARANCE.themeMode } : appearance)
  }, [loginShowing, appearance, showSettings])
  const [offline, setOffline] = useState(!navigator.onLine)

  // Tab-memory watchdog (lib/memoryWatchdog.ts): reloads the web client while it's in
  // the background if memory runs high or it's been open a day. No-op off desktop web.
  const appendSystemLineForMem = useSetAtom(appendSystemLineAtom)
  useEffect(() => {
    startMemoryWatchdog({
      onWarn: heap =>
        appendSystemLineForMem(
          `L4NT3RN is using a lot of memory (${Math.round(heap)} MB). Refresh the page soon — your game session stays connected.`,
        ),
    })
  }, [appendSystemLineForMem])
  // A launch-check update (desktop) surfaces in the title bar; a while-running update
  // (poll / web) is filtered to the panel rail (see PanelSidebar).
  const [launchUpdate, setLaunchUpdate] = useState(false)
  // Web only: after a reload (e.g. applying an update) the server may still hold this
  // client's live session, so start by waiting to resume rather than flashing login.
  // Resume a still-running server session on web load — but not when sign-in is
  // required and we're not signed in: the server rejects that WS, so there's nothing
  // to resume and we'd just wait out the timeout before showing the mandatory gate.
  const [resuming, setResuming] = useState(
    window.dr.app.platform === 'web' && !(window.dr.account?.required?.() && !window.dr.account?.isSignedIn?.()),
  )

  useEffect(() => {
    // Connectivity indicator: the red triangle shows only when actually offline.
    const update = () => setOffline(!navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  useEffect(
    () =>
      window.dr.updater.onReady(info => {
        if (info?.fromLaunch) setLaunchUpdate(true)
      }),
    [],
  )

  const updateSlot = <UpdateIcon offline={offline} updateReady={launchUpdate} />

  // True only when we attached to a session that was already running (the resume
  // path below), which is the one case where the game will never re-announce the
  // room/exp/hands it pushed before we reloaded. Gates the snapshot restore.
  const [resumedSession, setResumedSession] = useState(false)
  const resetSession = useSetAtom(resetSessionAtom)
  const say = useSetAtom(appendSystemLineAtom)
  const status = useAtomValue(connectionStatusAtom)
  // Remounts the game layout when a DIFFERENT running session is put on screen, so
  // nothing of the last one (restore flags, timers, capture state) carries over.
  const [viewKey, setViewKey] = useState(0)
  const viewSeq = useRef(0)
  const enterGame = (name: string, account: string, watch = false, resumed = false) => {
    setCharName(name)
    setAccountName(account)
    setWatching(watch)
    setResumedSession(resumed)
    setInGame(true)
    setShowReconnect(false)
  }
  // Open the reconnect overlay on the first sign-in screen. "Switch character" uses
  // it too, so you can change DR accounts or take a Beacon, not just pick another
  // character on the same account. The game keeps running behind it until a new
  // character is chosen, and the card's Back button (or Escape) backs out.
  const liveAtOpen = useRef(false)
  const openConnect = () => {
    liveAtOpen.current = status === 'connected'
    setShowReconnect(true)
  }
  // Changed their mind. If the switch had already ended the old session, log the
  // character that was being played back in rather than leaving them offline.
  const cancelConnect = (dropped: boolean) => {
    setShowReconnect(false)
    if (!dropped || !liveAtOpen.current || watching || !charName) return
    say(`[switch] Cancelled. Signing ${charName} back in.`)
    void signBackIn(charName, accountName)
      .catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }))
      .then(r =>
        say(
          r.error
            ? `[switch] Could not sign ${charName} back in: ${r.error}. Use Connect in the character menu.`
            : `[switch] ${charName} is back.`,
        ),
      )
  }
  const toLogin = () => {
    viewSeq.current++
    window.dr.account?.unwatch()
    resetSession()
    setWatching(false)
    setInGame(false)
  }
  // Put another of this account's running sessions on screen: another device's
  // (watching) or our own. Nothing is disconnected; the one we leave keeps running.
  // The name comes from the list so the layout is up before the replay arrives, then
  // the server is asked what we actually landed on: a watched session that ended in
  // between silently falls back to our own.
  //
  // `adopt` makes the target this device's own session rather than watching it (used
  // to go back to the session a cancelled login moved away from).
  const viewSession = (target: WatchSession, adopt = false) => {
    const api = window.dr.account
    if (!api) return
    const seq = ++viewSeq.current
    resetSession()
    setViewKey(k => k + 1)
    const own = target.own || (adopt && !!api.adopt)
    if (adopt && api.adopt) api.adopt(target.conn)
    else if (target.own) api.unwatch()
    else api.watch(target.conn)
    enterGame(target.charName, '', !own, own)
    void (async () => {
      const cur = (await api.sessions()).find(s => s.current)
      if (!cur || seq !== viewSeq.current) return
      if (cur.own && !cur.connected) {
        toLogin()
        return
      }
      if (cur.own && !own) {
        viewSession(cur)
        return
      }
      if (!cur.charName) return
      const account = cur.own ? accountOf(await window.dr.settings.getAll(), cur.charName) : ''
      if (seq !== viewSeq.current) return
      setCharName(cur.charName)
      setAccountName(account)
    })().catch(() => {
      /* link down: the transport reconnects and re-attaches */
    })
  }
  // A login for a DIFFERENT DR account than the session on screen: move this device
  // onto the session already holding that account (conn) or a fresh one (null) BEFORE
  // signing in, so the session on screen keeps running instead of being replaced.
  // The layout remounts empty behind the login card; the login fills it.
  const routeLogin = (conn: string | null) => {
    const api = window.dr.account
    if (!api?.adopt) return
    viewSeq.current++
    resetSession()
    setViewKey(k => k + 1)
    setWatching(false)
    api.adopt(conn ?? undefined)
  }
  // Leave a watched session WITHOUT disconnecting it (it keeps running for its owner):
  // back to our own character if it is still up, else to the login screen.
  const leaveWatch = async () => {
    const seq = viewSeq.current
    const list = await Promise.race([
      window.dr.account?.sessions().catch(() => []),
      new Promise<WatchSession[]>(r => window.setTimeout(() => r([]), 3000)),
    ])
    if (seq !== viewSeq.current) return // switched somewhere else meanwhile
    const own = list?.find(s => s.own && s.connected)
    if (own) viewSession(own)
    else toLogin()
  }

  // Resume decision (web). The freshly-loaded page reconnects with its persisted
  // connId; the server re-attaches to a still-live session for that conn. We ASK the
  // server directly (request/response) whether it holds a live game connection and —
  // critically — which character it's ACTUALLY connected as, rather than racing a
  // fixed timer against connect/disconnect events. The WS transport queues these
  // invokes until the socket opens, so they resolve once a (possibly cold-starting)
  // server answers.
  //
  // A tapped push for a game prompt names the session it came from (sw.js: a cold
  // start gets it as ?prompt=<conn>, a running app as a message). When that is another
  // device's session, watch it here: the server then offers its pending prompt to this
  // client, so the reply window opens on the device in hand. Waits out the resume.
  const viewSessionRef = useLatest(viewSession)
  const [promptConn, setPromptConn] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search)
    const conn = params.get('prompt')
    if (!conn) return null
    params.delete('prompt')
    const q = params.toString()
    window.history.replaceState(null, '', window.location.pathname + (q ? `?${q}` : '') + window.location.hash)
    return conn
  })
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; conn?: unknown } | null
      if (d?.type === 'open-prompt' && typeof d.conn === 'string') setPromptConn(d.conn)
    }
    sw.addEventListener('message', onMessage)
    return () => sw.removeEventListener('message', onMessage)
  }, [])
  useEffect(() => {
    const api = window.dr.account
    if (!promptConn || resuming || !api) return
    let cancelled = false
    void (async () => {
      // The socket may still be coming up: retry the session list for a few seconds.
      for (let i = 0; i < 8 && !cancelled; i++) {
        try {
          const target = (await api.sessions()).find(s => s.conn === promptConn)
          if (target) {
            if (!target.current && !cancelled) viewSessionRef.current(target)
            break
          }
        } catch {
          /* not connected yet */
        }
        await new Promise(r => window.setTimeout(r, 1000))
      }
      if (!cancelled) setPromptConn(null)
    })()
    return () => {
      cancelled = true
    }
  }, [promptConn, resuming, viewSessionRef])

  // The character comes from the SERVER (game:get-char), never from the client's saved
  // lastCharacter: a reload can't be told which of several characters this conn is
  // running, and account-shared settings drift across devices, so lastCharacter can
  // name a DIFFERENT character than the live session — which is exactly what dropped a
  // resume into the wrong character. Saved settings are only a fallback for when the
  // server reports no name (older server, or the name isn't parsed yet).
  useEffect(() => {
    if (!resuming) return
    let settled = false
    const settle = (enter?: { name: string; account: string }) => {
      if (settled) return
      settled = true
      // Anything that settles WITH a character came from a live server session:
      // nothing reconnected, so the snapshot is the only way those panels refill.
      if (enter) enterGame(enter.name, enter.account, false, true)
      setResuming(false)
    }
    void (async () => {
      try {
        const status = await window.dr.game.getStatus()
        if (status !== 'connected') {
          settle()
          return
        } // no live session → login
        // Live session — get the character it's actually connected as. Briefly retry
        // if the name hasn't been parsed yet (rare: resuming mid-connect).
        let serverChar = ''
        for (let i = 0; i < 4 && !serverChar; i++) {
          serverChar = ((await window.dr.game.getChar()) ?? '').trim()
          if (!serverChar) await new Promise(r => setTimeout(r, 400))
        }
        const s = await window.dr.settings.getAll()
        const name = serverChar || (s.accounts?.find(a => a.name === s.lastAccount)?.lastCharacter ?? '')
        // Resolve the owning account (for labels + the switch-character shortcut) from
        // the resolved character; fall back to the last-used account.
        settle({ name, account: accountOf(s, name) })
      } catch {
        settle() // socket closed / server unreachable → fall through to login
      }
    })()
    // Fallback: if the server never answers (unreachable / stuck cold start), stop
    // waiting and show login rather than hanging on the splash. Generous, since a
    // freshly-deployed server can take several seconds to accept the socket.
    const timer = window.setTimeout(() => settle(), 10000)
    return () => {
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once at start-up: which character to resume is decided a single time
  }, [])

  if (resuming) return <ResumeSplash />

  return (
    <>
      {!inGame && (
        <div className="app-titlebar-shell">
          {updateSlot}
          <WindowControls />
        </div>
      )}
      {!inGame ? (
        <LoginFlow onEnterGame={enterGame} onViewSession={viewSession} onOpenSettings={() => setShowSettings(true)} />
      ) : (
        <GameLayout
          key={viewKey}
          charName={charName}
          accountName={accountName}
          watching={watching}
          resumed={resumedSession}
          loginOpen={showReconnect}
          onLeaveWatch={() => void leaveWatch()}
          onViewSession={viewSession}
          onOpenSettings={() => setShowSettings(true)}
          onRequestConnect={openConnect}
          onSwitchCharacter={openConnect}
          updateSlot={updateSlot}
        />
      )}
      {inGame && showReconnect && (
        <div className="reconnect-overlay">
          <LoginFlow
            onEnterGame={enterGame}
            onViewSession={viewSession}
            onCancel={cancelConnect}
            currentChar={charName}
            onOpenSettings={() => setShowSettings(true)}
            onRouteLogin={routeLogin}
            onReturnTo={s => viewSession(s, true)}
          />
        </div>
      )}
      {showSettings && (
        <ErrorBoundary name="Settings" variant="modal" onClose={() => setShowSettings(false)}>
          <SettingsModal charName={charName} onClose={() => setShowSettings(false)} />
        </ErrorBoundary>
      )}
      {/* Script files popped out of Settings — outside it, so they outlive it. */}
      <ScriptPopouts />
    </>
  )
}

export default function App() {
  return (
    <ErrorBoundary name="L4NT3RN" variant="app">
      <Provider>
        <AppInner />
      </Provider>
    </ErrorBoundary>
  )
}
