import { useState, useEffect, useRef } from 'react'
import { useLatest } from '../../hooks/useLatest'
import { MaintenanceBanner, useMaintenance } from './MaintenanceBanner'
import {
  type GameCode,
  INSTANCE_LABELS,
  type LoginPath,
  type SGECharacter,
  type SGEInstance,
  type SavedAccount,
  type Screen,
  TABBED,
  sortBeacons,
} from './login/types'
import { LICH_DISMISS_KEY, type LichUpdate, LichUpdateBanner, Shell, TabBar, readDismissed } from './login/Shell'
import { AccountListScreen, CredentialsScreen, MagiloomAccountScreen, SyncBadge, WatchSelectScreen } from './login/AccountScreens'
import { BeaconsScreen, CharacterSelectScreen, ConnectingScreen, InstanceSelectScreen } from './login/GameScreens'
import { CharGenScreen } from './login/CharGen'

interface LoginFlowProps {
  onEnterGame: (characterName: string, accountName: string) => void
  /** Show another of the account's running sessions (web, paid). */
  onViewSession: (s: WatchSession) => void
  /** In-game overlay only: back out of the login. `dropped` means the session being
   *  switched away from had already been ended, so it can't simply be returned to. */
  onCancel?: (dropped: boolean) => void
  /** The character behind the overlay. */
  currentChar?: string
  onOpenSettings: () => void
  /** In-game overlay, web: move this device onto another of its sessions (conn) or a
   *  fresh one (null) before a login for a different DR account, so the session on
   *  screen keeps running. */
  onRouteLogin?: (conn: string | null) => void
  /** Go back to a session a cancelled, routed login moved away from. */
  onReturnTo?: (s: WatchSession) => void
}

/** The DR account a character was last signed in from, or '' when nothing says. */
function accountForChar(s: Awaited<ReturnType<typeof window.dr.settings.getAll>>, name: string): string {
  const lc = (v: string): string => v.toLowerCase()
  if (!name) return ''
  const path = [...(s.loginPaths ?? [])].sort((x, y) => (y.usedAt ?? 0) - (x.usedAt ?? 0)).find(b => lc(b.charName) === lc(name))
  if (path) return path.account
  return s.accounts?.find(a => a.lastCharacter && lc(a.lastCharacter) === lc(name))?.name ?? ''
}

// ─── Root controller ──────────────────────────────────────────────────────────
export function LoginFlow({ onEnterGame, onViewSession, onCancel, currentChar, onOpenSettings, onRouteLogin, onReturnTo }: LoginFlowProps) {
  // Mandatory sign-in gate (web only; desktop has no `account` API). When the server
  // requires an account and we're not signed in, open straight on the Magiloom
  // account screen with no way to skip it — every other screen needs a live WS the
  // server won't grant until we're authenticated.
  const requireAcct = !!window.dr.account?.required?.()
  const mustSignIn = requireAcct && !window.dr.account?.isSignedIn?.()
  const [screen, setScreen] = useState<Screen>(mustSignIn ? 'magiloom-account' : 'credentials')
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([])
  const [activeAccount, setActiveAccount] = useState('')
  const [instances, setInstances] = useState<SGEInstance[]>([])
  const [characters, setCharacters] = useState<SGECharacter[]>([])
  const [lastCharId, setLastCharId] = useState<string | undefined>()
  const [selectedChar, setSelectedChar] = useState<SGECharacter | null>(null)
  const selectedCharRef = useRef<SGECharacter | null>(null)
  const activeAccountRef = useRef('')
  // Last-played account + character, recovered from settings on mount. On a COLD
  // resume (a page reload / update that reconnects to a still-running server session)
  // the user never walked through character-select, so selectedCharRef is null — these
  // stand in so we re-enter the game as the right character instead of a blank one.
  const lastAccountRef = useRef('')
  const lastCharNameRef = useRef('')
  const [logLines, setLogLines] = useState<string[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [useLich, setUseLich] = useState(false)
  const [lichAvailable, setLichAvailable] = useState(false)
  const useLichRef = useRef(false)
  const [magiAccount, setMagiAccount] = useState<MagiloomAccount | null>(null)
  const [lichUpdate, setLichUpdate] = useState<LichUpdate | null>(null)
  // Which Simutronics game to sign in to. Drives which instances the server screen
  // lists; seeded from what the account actually has once SGE answers.
  const [game, setGame] = useState<GameCode>('DR')
  const [beacons, setBeacons] = useState<LoginPath[]>([])
  // Where the connecting screen's Back should return to — the character list on a
  // normal login, the beacon list when a beacon was replaying.
  const [connectBack, setConnectBack] = useState<Screen>('character-select')

  useEffect(() => {
    void Promise.all([window.dr.settings.getAll(), window.dr.lich.detectPath()]).then(([s, detected]) => {
      setSavedAccounts(s.accounts ?? [])
      setBeacons(sortBeacons(s.loginPaths ?? []))
      // Land on the last-used account, prefilled (its saved password fills in
      // behind it). Other saved accounts are one click away.
      if (s.lastAccount) setActiveAccount(s.lastAccount)
      // Remember the last-played identity for the cold-resume fallback below.
      lastAccountRef.current = s.lastAccount ?? ''
      lastCharNameRef.current = s.accounts?.find(a => a.name === s.lastAccount)?.lastCharacter ?? ''
      // Lich is available when a path is configured or auto-detected (desktop),
      // or the server reports a shared install (web/PWA). Default the toggle to
      // the user's last choice, else to whether Lich is available at all.
      const available = !!(s.lichPath || detected)
      setLichAvailable(available)
      const initial = s.connectWithLich ?? available
      setUseLich(initial)
      useLichRef.current = initial
    })
  }, [])

  // Reflect an existing Magiloom sign-in (web only) in the sync badge. Also validates
  // the stored token: when sign-in is required and the token turns out stale/expired
  // (current() resolves null), clear it and fall back to the mandatory gate — otherwise
  // isSignedIn() (presence-only) would let us past a token the server will reject.
  useEffect(() => {
    const api = window.dr.account
    if (!api?.isSignedIn()) return
    void api.current().then(a => {
      if (a) setMagiAccount(a)
      else if (requireAcct) {
        api.signOut()
        setMagiAccount(null)
        setScreen('magiloom-account')
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- validates the stored token once, when the login screen opens
  }, [])

  // After signing in/out, the socket re-buckets to the account (or device); pull the
  // now-current saved DR accounts for this identity and return to the list.
  const refreshSettings = async () => {
    const s = await window.dr.settings.getAll()
    setSavedAccounts(s.accounts ?? [])
    setBeacons(sortBeacons(s.loginPaths ?? []))
    return s
  }

  const onMagiloomSignedIn = async (a: MagiloomAccount) => {
    setMagiAccount(a)
    await refreshSettings()
    setScreen('credentials')
  }
  const onMagiloomSignOut = async () => {
    window.dr.account?.signOut()
    setMagiAccount(null)
    // When an account is mandatory, signing out returns to the gate rather than the
    // (now unauthenticated, server-rejected) DR account list.
    if (requireAcct) {
      setScreen('magiloom-account')
      return
    }
    await refreshSettings()
  }

  // Account footer shown on the entry screens: sync status + (paid) a watch entry.
  const accountFooter = (
    <>
      <SyncBadge
        account={magiAccount}
        onSignIn={() => {
          setError('')
          setScreen('magiloom-account')
        }}
        onSignOut={onMagiloomSignOut}
      />
      {magiAccount?.tier === 'paid' && (
        <button
          className="login-btn-secondary"
          onClick={() => {
            setError('')
            setScreen('watch-select')
          }}
        >
          🔗 Connect to a live session
        </button>
      )}
    </>
  )

  // Persist the toggle so it's remembered next login; keep a ref so the character
  // handler reads the current value without re-creating listeners.
  const toggleLich = (on: boolean) => {
    setUseLich(on)
    useLichRef.current = on
    void window.dr.settings.patch({ connectWithLich: on })
  }

  // Subscribed once; App passes a new callback every render.
  const onEnterGameRef = useLatest(onEnterGame)

  // ── One session per DR account (web, paid) ────────────────────────────────
  // Signing in a character on a DIFFERENT DR account from the live session on screen
  // must not replace it — both accounts can be online at once. So before the first
  // SGE call, move this device onto the session already holding that account, or a
  // fresh one, and leave the other running (it stays in Running sessions). Same DR
  // account → reuse the session in place: DR allows one character per account anyway,
  // so the old one is going either way. Free/anonymous sessions aren't held once left,
  // so they keep the old replace-in-place behaviour.
  const routedFromRef = useRef<WatchSession | null>(null)

  // ── Backing out (in-game overlay) ──────────────────────────────────────────
  // Until a character is picked nothing has touched the running session, so this just
  // closes. Once one has, the old session is being (or has been) ended: let the request
  // settle, stop the new login, and tell App there's nothing left behind the overlay.
  const cancelledRef = useRef(false)
  const connectRef = useRef<Promise<unknown> | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const cancel = async () => {
    if (!onCancel || cancelledRef.current) return
    cancelledRef.current = true
    // This login moved to its own session: the one we came from was never touched, so
    // stop whatever started here and go back to it.
    const from = routedFromRef.current
    if (from && onReturnTo) {
      if (connectRef.current) {
        setCancelling(true)
        await Promise.race([connectRef.current, new Promise(r => setTimeout(r, 10_000))]).catch(() => {})
        try {
          await window.dr.game.disconnect()
          await window.dr.lich.stop()
        } catch {
          /* link down */
        }
      }
      onReturnTo(from)
      return
    }
    if (!connectRef.current) {
      onCancel(false)
      return
    }
    setCancelling(true)
    let dropped = true
    try {
      await Promise.race([connectRef.current, new Promise(r => setTimeout(r, 10_000))]).catch(() => {})
      const [status, char] = await Promise.all([window.dr.game.getStatus(), window.dr.game.getChar()])
      // Refused before anything was torn down (e.g. "Session expired").
      dropped = !(status === 'connected' && !!currentChar && char?.toLowerCase() === currentChar.toLowerCase())
      if (dropped) {
        await window.dr.game.disconnect()
        await window.dr.lich.stop()
      }
    } catch {
      /* link down, so the session can't be asked about: treat it as dropped */
    }
    onCancel(dropped)
  }
  const cancelRef = useLatest(cancel)
  const canCancel = !!onCancel
  useEffect(() => {
    if (!canCancel) return
    const onKey = (e: KeyboardEvent) => {
      // Settings can be open on top of this; that Escape is its own.
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.modal-overlay')) void cancelRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canCancel, cancelRef])

  const routeForAccount = async (account: string) => {
    const api = window.dr.account
    if (!onRouteLogin || !api?.adopt || magiAccount?.tier !== 'paid') return
    try {
      const [list, s] = await Promise.all([api.sessions(), window.dr.settings.getAll()])
      const cur = list.find(x => x.current)
      if (!cur?.connected) return // nothing live here to protect
      const lc = (v: string): string => v.toLowerCase()
      const curAcct = accountForChar(s, cur.charName)
      if (curAcct && lc(curAcct) === lc(account)) return // same DR account: replace in place
      const holder = list.find(x => !x.current && x.connected && lc(accountForChar(s, x.charName)) === lc(account))
      routedFromRef.current = routedFromRef.current ?? cur
      onRouteLogin(holder ? holder.conn : null)
      // Wait for the socket to land on the new session: its attach replay (game
      // connected/disconnected) is delivered before this answer, so none of it can be
      // mistaken for the login below completing.
      await api.sessions().catch(() => {})
    } catch {
      /* couldn't ask: fall back to signing in on the session we're on */
    }
  }

  const selectCharacter = (char: SGECharacter, account: string, lich: boolean) => {
    const p = window.dr.auth.selectCharacter(char.id, char.name, account, lich)
    connectRef.current = p
    return p
  }

  // Keep a ref of the active account so the connection listeners (registered
  // once) always read the current value rather than a stale closure.
  useEffect(() => {
    activeAccountRef.current = activeAccount
  }, [activeAccount])

  useEffect(() => {
    // Which character/account to enter as. A fresh login has selectedCharRef set (the
    // user just picked); a cold resume falls back to the last-played identity so the
    // reconnect lands back in-game as the right character.
    const resumeAcct = () => activeAccountRef.current || lastAccountRef.current
    let gone = false
    // With no character picked here, the session was already running: ask which
    // character it is. The saved name may not have loaded yet (this event can land
    // first, which entered the game nameless) and may be another character's anyway.
    const enter = async () => {
      if (cancelledRef.current) return
      // Moved to another session for this login: that session's attach replay isn't
      // our login finishing. Only a connect after the character was picked counts.
      if (routedFromRef.current && !connectRef.current) return
      const name = selectedCharRef.current?.name ?? ((await window.dr.game.getChar().catch(() => '')) || lastCharNameRef.current)
      if (!gone && !cancelledRef.current) onEnterGameRef.current(name, resumeAcct())
    }
    const unsubs = [
      window.dr.lich.onStatus((s: string) => {
        if (s === 'ready') void enter()
      }),
      window.dr.game.onConnected(() => void enter()),
      window.dr.lich.onError((msg: string) => setError(msg)),
      window.dr.lich.onLog((l: string) => setLogLines(prev => [...prev.slice(-99), l.trimEnd()])),
    ]
    return () => {
      gone = true
      unsubs.forEach(fn => fn())
    }
  }, [onEnterGameRef])

  // ── Beacons ────────────────────────────────────────────────────────────────
  // Light a beacon for the path just walked. One per account+server+character, so
  // repeat logins refresh the existing entry (Lich choice, timestamp) instead of
  // piling up duplicates.
  const lightBeacon = async (inst: SGEInstance, char: SGECharacter, account: string, lich: boolean) => {
    const s = await window.dr.settings.getAll()
    const prior = s.loginPaths ?? []
    const same = (b: LoginPath) =>
      b.account.toLowerCase() === account.toLowerCase() && b.instance === inst.code && b.charName.toLowerCase() === char.name.toLowerCase()
    const entry: LoginPath = {
      id: prior.find(same)?.id ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      account,
      game: inst.code.startsWith('GS') ? 'GS4' : 'DR',
      instance: inst.code,
      instanceName: INSTANCE_LABELS[inst.code] ?? inst.name,
      charId: char.id,
      charName: char.name,
      lich,
      usedAt: Date.now(),
    }
    const loginPaths = [entry, ...prior.filter(b => !same(b))]
    setBeacons(sortBeacons(loginPaths))
    await window.dr.settings.patch({ loginPaths })
  }

  const forgetBeacon = async (id: string) => {
    const s = await window.dr.settings.getAll()
    const loginPaths = (s.loginPaths ?? []).filter(b => b.id !== id)
    setBeacons(sortBeacons(loginPaths))
    await window.dr.settings.patch({ loginPaths })
  }

  // Replay a saved path end to end. Every step can fail on its own (password
  // forgotten, server down, character deleted), so each one reports where it broke
  // rather than dumping the user back at the start with a generic error.
  //
  // `created` is the same walk for a character that has just left the generator
  // (enterCreated): failures land on the sign-in screen and are worded for that.
  const runBeacon = async (b: LoginPath, created = false) => {
    setError('')
    setLogLines([])
    const pw = await window.dr.auth.getPassword(b.account)
    if (!pw) {
      setActiveAccount(b.account)
      setScreen('credentials')
      setError(
        created ? `${b.charName} is ready — sign in to play.` : `No saved password for ${b.account} — sign in once to relight this beacon.`,
      )
      return
    }
    setActiveAccount(b.account)
    activeAccountRef.current = b.account
    setGame(b.game)
    setSelectedChar({ id: b.charId, name: b.charName })
    selectedCharRef.current = { id: b.charId, name: b.charName }
    setConnectBack(created ? 'credentials' : 'beacons')
    setLoading(true)
    setScreen('connecting')
    // Leaving the generator screen has just dropped its socket, with the new
    // character still standing in the world on it. Give the game a moment to
    // notice before signing the same character in again.
    if (created) await new Promise(r => setTimeout(r, 1500))
    if (cancelledRef.current) return
    if (!created) await routeForAccount(b.account)
    if (cancelledRef.current) return

    const login = await window.dr.auth.login(b.account, pw)
    if (!login.ok) {
      setLoading(false)
      setError(login.error)
      return
    }
    setInstances(login.instances)

    const inst = await window.dr.auth.selectInstance(b.instance)
    if (!inst.ok) {
      setLoading(false)
      setError(inst.error)
      return
    }
    setCharacters(inst.characters)

    // SGE character ids can be reissued; fall back to the name before giving up.
    const char =
      inst.characters.find(c => c.id === b.charId) ?? inst.characters.find(c => c.name.toLowerCase() === b.charName.toLowerCase())
    if (!char) {
      setLoading(false)
      setError(
        created
          ? `${b.charName} isn't on ${b.account}'s character list yet — go back and sign in again.`
          : `${b.charName} is no longer on ${b.account}.`,
      )
      return
    }

    // Backed out while signing in: the running session hasn't been touched yet.
    if (cancelledRef.current) return
    selectedCharRef.current = char
    setUseLich(b.lich)
    useLichRef.current = b.lich
    const result = await selectCharacter(char, b.account, b.lich)
    setLoading(false)
    if (!result.ok) setError(result.error ?? 'Failed to connect.')
    else await lightBeacon({ code: b.instance, name: b.instanceName }, char, b.account, b.lich)
  }

  // The generator's final Finish went through. The character exists but the
  // generator session can't be played on, so sign in as them the ordinary way —
  // the same replay a beacon does — and light a beacon for next time.
  const enterCreated = (name: string) => {
    const inst = selectedInstRef.current
    const account = activeAccountRef.current
    if (!inst || !account) {
      setError('')
      setScreen('credentials')
      return
    }
    void runBeacon(
      {
        id: '',
        account,
        game: inst.code.startsWith('GS') ? 'GS4' : 'DR',
        instance: inst.code,
        instanceName: INSTANCE_LABELS[inst.code] ?? inst.name,
        charId: '',
        charName: name,
        lich: useLichRef.current,
        usedAt: Date.now(),
      },
      true,
    )
  }

  // Step 1: credentials → instance list
  const handleCredentials = async (account: string, password: string) => {
    setLoading(true)
    setError('')
    setLogLines([])
    await routeForAccount(account)
    if (cancelledRef.current) return
    const result = await window.dr.auth.login(account, password)
    setLoading(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    void window.dr.auth.savePassword(account, password)
    setActiveAccount(account)
    setInstances(result.instances)
    await refreshSettings()
    // Nothing to choose with a single DR instance — skip the server screen. (Once
    // GemStone is playable this also has to account for the game picker being the
    // only reason to stop here.)
    const drOnly = result.instances.filter(i => i.code.startsWith('DR'))
    if (drOnly.length === 1) {
      await handleInstanceSelect(drOnly[0]!)
    } else {
      setScreen('instance-select')
    }
  }

  // Step 2: instance → character list
  const selectedInstRef = useRef<SGEInstance | null>(null)
  const handleInstanceSelect = async (inst: SGEInstance) => {
    setLoading(true)
    setError('')
    const result = await window.dr.auth.selectInstance(inst.code)
    setLoading(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    selectedInstRef.current = inst
    setCharacters(result.characters)
    setConnectBack('character-select')
    setScreen('character-select')
  }

  // Step 3: character → Lich launch
  const handleCharacterSelect = async (char: SGECharacter) => {
    setSelectedChar(char)
    selectedCharRef.current = char
    setLoading(true)
    setError('')
    setLogLines([])
    setScreen('connecting')
    const result = await selectCharacter(char, activeAccount, useLichRef.current)
    setLoading(false)
    if (!result.ok) {
      setError(result.error ?? 'Failed to connect.')
      return
    }
    // The path worked — remember it so it's one click next time.
    const inst = selectedInstRef.current
    if (inst) await lightBeacon(inst, char, activeAccount, useLichRef.current)
  }

  // Ask again when the Magiloom sign-in changes: on web the server only answers
  // admins, so signing in on this screen can reveal it. Older servers lack the
  // channel and reject, which just means no banner.
  useEffect(() => {
    let cancelled = false
    window.dr.lich
      .updateInfo()
      .then(info => {
        if (!cancelled) setLichUpdate(info && info.latest !== readDismissed() ? info : null)
      })
      .catch(() => {
        if (!cancelled) setLichUpdate(null)
      })
    return () => {
      cancelled = true
    }
  }, [magiAccount?.email])
  // The scheduled-restart notice outranks the "Lich is out" one: when both exist they
  // are about the same update, and the restart time is the part that matters.
  const maint = useMaintenance()
  const refreshMaint = maint.refresh
  useEffect(() => {
    refreshMaint()
  }, [magiAccount?.email, refreshMaint])

  const dismissLichUpdate = () => {
    if (lichUpdate) {
      try {
        localStorage.setItem(LICH_DISMISS_KEY, lichUpdate.latest)
      } catch {
        /* private mode */
      }
    }
    setLichUpdate(null)
  }

  return (
    <Shell
      wide={screen === 'chargen'}
      cancel={
        onCancel && {
          label: cancelling ? 'Cancelling…' : currentChar ? `Back to ${currentChar}` : 'Cancel',
          busy: cancelling,
          run: () => void cancel(),
        }
      }
      // Not over the character creator: its card is wide enough to fill the scene.
      notice={
        screen === 'chargen' ? undefined : maint.state?.notice ? (
          <MaintenanceBanner variant="pill" m={maint} />
        ) : lichUpdate ? (
          <LichUpdateBanner info={lichUpdate} onDismiss={dismissLichUpdate} />
        ) : undefined
      }
      tabs={
        TABBED.includes(screen) ? (
          <TabBar
            tab={screen}
            onTab={s => {
              setError('')
              setScreen(s)
            }}
            onSettings={onOpenSettings}
          />
        ) : undefined
      }
    >
      {screen === 'account-list' && (
        <AccountListScreen
          accounts={savedAccounts}
          onSelect={a => {
            setActiveAccount(a.name)
            setLastCharId(a.lastCharacter)
            setError('')
            setScreen('credentials')
          }}
          onForget={name => window.dr.auth.forgetPassword(name)}
          onForgetAccount={async name => {
            await window.dr.auth.forgetAccount(name)
            await refreshSettings()
          }}
          onAddNew={() => {
            setActiveAccount('')
            setError('')
            setScreen('credentials')
          }}
          onBack={() => setScreen('credentials')}
        />
      )}
      {screen === 'magiloom-account' && (
        <MagiloomAccountScreen onDone={onMagiloomSignedIn} onBack={mustSignIn ? undefined : () => setScreen('credentials')} />
      )}
      {screen === 'watch-select' && <WatchSelectScreen onWatch={onViewSession} onBack={() => setScreen('credentials')} />}
      {screen === 'credentials' && (
        <CredentialsScreen
          initialAccount={activeAccount}
          onSubmit={handleCredentials}
          onOtherAccounts={
            savedAccounts.length > 0
              ? () => {
                  setError('')
                  setScreen('account-list')
                }
              : undefined
          }
          error={error}
          loading={loading}
          syncBadge={accountFooter}
        />
      )}
      {screen === 'beacons' && (
        <BeaconsScreen beacons={beacons} onRun={runBeacon} onForget={forgetBeacon} error={error} loading={loading} />
      )}
      {screen === 'instance-select' && (
        <InstanceSelectScreen
          instances={instances}
          onSelect={handleInstanceSelect}
          onBack={() => setScreen('credentials')}
          error={error}
          loading={loading}
          game={game}
          onGame={setGame}
        />
      )}
      {screen === 'character-select' && (
        <CharacterSelectScreen
          characters={characters}
          lastCharId={lastCharId}
          onSelect={handleCharacterSelect}
          onCreate={
            window.dr.chargen
              ? () => {
                  setError('')
                  setScreen('chargen')
                }
              : undefined
          }
          onBack={() => setScreen(instances.length > 1 ? 'instance-select' : 'credentials')}
          error={error}
          loading={loading}
          useLich={useLich}
          lichAvailable={lichAvailable}
          onToggleLich={toggleLich}
        />
      )}
      {screen === 'chargen' && (
        // Leaving drops the generator socket; the SGE session was consumed to
        // launch it, so the way back to a character list is a fresh sign-in.
        <CharGenScreen
          onLeave={() => {
            setError('')
            setScreen('credentials')
          }}
          onCreated={enterCreated}
        />
      )}
      {screen === 'connecting' && (
        <ConnectingScreen
          characterName={selectedChar?.name ?? ''}
          logLines={logLines}
          error={error}
          onBack={() => {
            setError('')
            setScreen(connectBack)
          }}
        />
      )}
    </Shell>
  )
}
