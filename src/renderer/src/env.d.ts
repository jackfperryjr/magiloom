/// <reference types="vite/client" />

import type { MapDB, Zone } from './lib/mapModel'

interface SGECharacter  { id: string; name: string }
interface SGEInstance   { code: string; name: string }
interface SavedAccount  { name: string; lastCharacter?: string }
/** A saved one-click login route — see AppSettings.loginPaths. */
interface LoginPath {
  id:           string
  account:      string
  game:         'DR' | 'GS4'
  instance:     string
  instanceName: string
  charId:       string
  charName:     string
  lich:         boolean
  usedAt:       number
}

/** A click-to-run button in the Scripts panel — see lib/quickActions.ts. */
interface QuickAction {
  id:     string
  label:  string
  kind:   'command' | 'cmd' | 'lich'
  target: string
}

interface AppSettings {
  lichPath:         string
  connectWithLich?: boolean            // login toggle: route this session through Lich
  scriptDir:        string
  accounts:         SavedAccount[]
  lastAccount:      string
  // Saved one-click login routes ("beacons"), recorded on every successful login:
  // account → game → server → character → Lich. See components/ui/LoginFlow.tsx.
  loginPaths?:      LoginPath[]
  fontSize:         number
  fontFamily:       string
  theme:            string
  timestamps:       boolean
  density:          'cozy' | 'compact'
  outputBufferSize: number
  functionKeys:     Record<string, string>
  quickActions?:    QuickAction[]
  aliases?:         { id: string; pattern: string; command: string; enabled: boolean; class?: string }[]
  triggers?:        { id: string; pattern: string; isRegex: boolean; command: string; enabled: boolean; class?: string }[]
  highlights:       unknown[]
  classes?:         Record<string, boolean>
  vars?:            Record<string, string>
  passwords:        Record<string, string>
  avatars?:         Record<string, string>
  avatarCrops?:     Record<string, { zoom: number; px: number; py: number }>
  avatarTokens?:    Record<string, string>
  avatarShare?:     boolean
  itemManagerView?: 'table' | 'cards'   // List/Cards choice in the item manager (global — a layout preference is about the person, not the character)
  itemManagerSort?: { key: string; dir: 'asc' | 'desc' }  // sort order in the item manager (global, same reasoning)
  injuryMode?:      number   // which injury view the Body panel asks the game for, 0-5 (see lib/injuries.ts)
  bodyTextMode?:    boolean  // render the Body panel as a text list instead of the figure
  verbs?:           string[]
  // Web only: how many days the server keeps this user's Lich session logs. Lich
  // never removes its own, so unbounded they fill the volume. Global — Lich writes
  // into one per-user home, so there's no per-character disk to bound. The server
  // clamps this to its own ceiling and also enforces a per-user byte cap, so a
  // heavy account can be trimmed sooner than the day count implies.
  lichLogRetentionDays?: number
  /** Sign back in after a drop nobody here asked for. Default on. */
  autoReconnect?: boolean
  notifications?:   {
    sound:      boolean
    desktop:    boolean
    mention:    boolean
    whisper:    boolean
    disconnect: boolean
    message:    boolean   // Magiloom character-to-character messages
    ttsMention?: boolean
    ttsWhisper?: boolean
  }
  // User-defined "watch" alerts: fire toast/desktop/sound/speak when incoming game
  // text matches. Global (shared across characters). See components/ui/Notifications.tsx.
  notifRules?:      {
    id: string; label: string; pattern: string; isRegex: boolean
    toast: boolean; desktop: boolean; sound: boolean; tts?: boolean; enabled: boolean
  }[]
  // Action prompts: a modal with the reply prefilled when the game asks you to type
  // or say something. Global. See components/ui/ActionPrompt.tsx. `discord`: web
  // only, operators only — also post them to the server's Discord webhook.
  actionPrompts?:   { enabled: boolean; discord?: boolean }
  // Lines marked "Not a prompt" (normalized keys, lib/actionPrompt promptKey).
  // Written straight from the modal, so kept apart from the Settings-save payload.
  actionPromptIgnores?: string[]
  // Opt-in Web Push for conversation/mentions, evaluated server-side so it fires
  // even when the PWA is closed. Only effective on the hosted web app (the desktop
  // app has no server). See magiserver/src/trigger-engine.ts.
  push?:            {
    enabled: boolean
    mention: boolean
    whisper: boolean
    speech:  boolean
    thought: boolean
    message: boolean   // Magiloom character-to-character messages
    actionPrompt?: boolean   // game prompts asking for a reply (unset = on)
  }
  // Legacy global logging flag — now per character (CharSettings.logging); kept
  // only as the fallback default for setups saved before the split.
  logging?:         boolean
  // Web/PWA only: hold a Screen Wake Lock while a game session is connected, so a
  // phone/tablet display won't dim or lock while you watch hands-off. Undefined =
  // on (the desktop app ignores it). See src/web/wakeLock.ts.
  keepScreenOn?:    boolean
  // Ambient visual layers over the game panel (see AmbientOverlay). Undefined = on.
  // Room tint colours the panel edges by locale; combat heat flares a red rim when
  // you take a hit and the strike flash an amber one when you land one; room effects
  // are the per-place particle layers (forge embers, underwater bubbles); death
  // drains the panel's colour while you're dead. The day/night sky tint and the
  // weather field are not toggleable — they are the baseline the rest layers onto.
  //
  // The two combat cues are separate toggles rather than one: they fire at very
  // different rates (you land far more blows than you take), so which of them is too
  // much is a matter of how you fight.
  ambientRoomTint?:    boolean
  ambientHeat?:        boolean
  ambientStrike?:      boolean
  ambientRoomEffects?: boolean
  ambientDeath?:       boolean
  // The once-a-minute silent WEATHER poll (App.tsx) that keeps the weather field
  // honest until the server starts sending <drWeather> itself. Undefined = on.
  ambientWeatherPoll?: boolean
  // Procedural ambient sound (see lib/ambientAudio.ts) — rain while it rains, a
  // fire in a forge, bubbles underwater. Synthesized, so there are no audio assets
  // and intensity tracks weather severity directly. Undefined = on, matching the
  // ambient visual layers above; volume undefined = 0.5.
  ambientSound?:        boolean
  ambientSoundVolume?:  number
  ambientSoundLayers?:  { rain?: boolean; wind?: boolean; fire?: boolean; water?: boolean }
  /** Go quiet while the window is hidden. Undefined = on. */
  ambientSoundPauseHidden?: boolean
  // Animated login-screen art (see components/ui/LoginArt.tsx). The scene is
  // chosen from the real-world calendar and clock; loginArtScene pins one by key
  // (see SCENES in lib/loginScene.ts) or is undefined/calendar to follow the
  // calendar. Undefined = on.
  loginArt?:         boolean
  loginArtScene?:    string
  loginArtHolidays?: boolean
}

interface CharSettings {
  functionKeys: Record<string, string>
  quickActions: QuickAction[]
  aliases:      NonNullable<AppSettings['aliases']>
  triggers:     NonNullable<AppSettings['triggers']>
  highlights:   unknown[]
  classes:      Record<string, boolean>
  // Using the account-wide shared highlights (+ class states). While true,
  // `highlights`/`classes` above are the shared ones and saving them updates the
  // shared set; own* are this character's own, kept for when it opts back out.
  shareHighlights: boolean
  ownHighlights?:  unknown[]
  ownClasses?:     Record<string, boolean>
  vars:         Record<string, string>
  logging:      boolean
  appearance?:   { theme: string; fontSize: number; fontFamily: string; density: 'cozy' | 'compact' }
  panels?:       { id: string; label: string; visible: boolean }[]
  panelHeights?: Record<string, number>
}

interface DrAPI {
  settings: {
    getAll: () => Promise<AppSettings>
    patch:  (p: Partial<AppSettings>) => Promise<void>
    getChar:   (name: string) => Promise<CharSettings>
    patchChar: (name: string, partial: Partial<CharSettings>) => Promise<void>
  }
  avatar: {
    enabled: () => Promise<boolean>
    get:     (name: string) => Promise<string | null>
    publish: (charName: string, dataUrl: string) => Promise<{ ok: boolean; error?: string }>
    remove:  (charName: string) => Promise<{ ok: boolean; error?: string }>
  }
  portrait: {
    generate: (name: string, prompt: string) => Promise<string | null>
  }
  auth: {
    login: (account: string, password: string) => Promise<
      { ok: true; instances: SGEInstance[] } | { ok: false; error: string }
    >
    selectInstance: (instanceCode: string) => Promise<
      { ok: true; characters: SGECharacter[] } | { ok: false; error: string }
    >
    selectCharacter: (characterId: string, characterName: string, accountName: string, useLich?: boolean) => Promise<
      { ok: true } | { ok: false; error: string }
    >
    savePassword:   (account: string, password: string) => Promise<void>
    getPassword:    (account: string)                   => Promise<string | null>
    forgetPassword: (account: string)                   => Promise<void>
    forgetAccount:  (account: string)                   => Promise<void>
  }
  /** DragonRealms' character generator. Optional: a host without it shows creation as unavailable. */
  chargen?: {
    start: () => Promise<{ ok: true } | { ok: false; error: string }>
    send:  (line: string) => Promise<void>
    stop:  () => Promise<void>
    onConnected: (cb: () => void)          => () => void
    onData:      (cb: (t: string) => void) => () => void
    onError:     (cb: (m: string) => void) => () => void
    onClosed:    (cb: () => void)          => () => void
  }
  lich: {
    detectPath: () => Promise<string>
    // Newer lich-5 release than the install in use, else null. Web: admins only.
    updateInfo: () => Promise<{ installed: string; latest: string; url: string; managed?: { prsUrl: string } } | null>
    stop:          () => Promise<void>
    launchSidecar: (charName: string) => Promise<{ ok: boolean; error?: string }>
    listFiles:  () => Promise<{ dir: 'profiles' | 'custom'; name: string; size: number; mtime: number }[]>
    readFile:   (rel: string) => Promise<{ path: string; content: string }>
    writeFile:  (rel: string, content: string) => Promise<{ path: string }>
    deleteFile: (rel: string) => Promise<{ path: string }>
    // Lich's OWN session logs, distinct from `logs` below (which is Magiloom's).
    // `xmlOnly` defaults false: the flattened .log is worth showing in the picker
    // even though only the .xml is worth analyzing.
    listLogs:   (xmlOnly?: boolean) => Promise<LichLogEntry[]>
    readLog:    (rel: string) => Promise<{ path: string; content: string; size: number; truncated: boolean }>
    deleteLog:  (rel: string) => Promise<{ removed: string[] }>
    onLog:    (cb: (l: string) => void) => () => void
    onStatus: (cb: (s: string) => void) => () => void
    onError:  (cb: (m: string) => void) => () => void
  }
  logs: {
    list:   () => Promise<LogFileEntry[]>
    read:   (name: string) => Promise<{ name: string; content: string; size: number; truncated: boolean }>
    delete: (name: string) => Promise<{ removed: string[] }>
  }
  script: {
    list:       () => Promise<string[]>
    running:    () => Promise<{ id: number; name: string; state: string }[]>
    defaultDir: () => Promise<string>
    run:      (name: string, args?: string[]) => Promise<{ ok: boolean; error?: string }>
    stop:     (id?: number) => Promise<void>
    readFile:   (name: string) => Promise<{ name: string; content: string }>
    writeFile:  (name: string, content: string) => Promise<{ name: string }>
    deleteFile: (name: string) => Promise<{ name: string }>
    onOutput: (cb: (line: string) => void) => () => void
    onStatus: (cb: (info: { id: number; name: string; state: string }) => void) => () => void
  }
  app: {
    getVersion:   () => Promise<string>
    openExternal: (url: string) => Promise<void>
    chooseFolder: () => Promise<string | null>
    chooseFile:   (filters?: { name: string; extensions: string[] }[]) => Promise<string | null>
    openTextFile: (filters?: { name: string; extensions: string[] }[]) => Promise<{ path: string; content: string; error?: string } | null>
    platform:     string
  }
  window: {
    minimize:         () => Promise<void>
    toggleMaximize:   () => Promise<void>
    close:            () => Promise<void>
    isMaximized:      () => Promise<boolean>
    onMaximizeChange: (cb: (maximized: boolean) => void) => () => void
  }
  updater: {
    check:       () => Promise<void>
    install:     () => Promise<void>
    onAvailable: (cb: (version: string) => void) => () => void
    onReady:     (cb: (info?: { fromLaunch?: boolean }) => void) => () => void
    onError:     (cb: (message: string) => void) => () => void
  }
  game: {
    getStatus:      ()               => Promise<string>
    getChar:        ()               => Promise<string>
    disconnect:     ()               => Promise<void>
    send:           (d: string)      => Promise<void>
    /** `replayed` (web): scrollback re-sent on attach, not live output. */
    onData:         (cb: (r: string, replayed?: boolean) => void) => () => void
    onSent:         (cb: (cmd: string) => void) => () => void
    onConnected:    (cb: () => void)           => () => void
    onDisconnected: (cb: () => void)           => () => void
    onError:        (cb: (e: string) => void)  => () => void
    // Web only: when (epoch ms) the link to the Magiloom server last had to be
    // RE-opened, 0 if it never dropped. A game disconnect reported right after one
    // means the server lost the session, not that the game closed it.
    linkReopenedAt?: () => number
  }
  broadcast: {
    send:       (cmd: string) => Promise<void>
    setReceive: (on: boolean) => Promise<void>
    onIncoming: (cb: (cmd: string) => void) => () => void
  }
  // Account inventory — every character's last INVENTORY LIST / VAULT report. On the
  // web it belongs to the signed-in Magiloom account and follows it everywhere; on
  // the desktop there is no account, so it is one file for the machine.
  // GitHub → profiles/ + custom/ sync. Web only (the push lands on magiserver), so absent on
  // the desktop; `available` is false when not signed in to a Magiloom account.
  profileSync?: {
    status:      () => Promise<ProfileSyncStatus>
    setEnabled:  (on: boolean) => Promise<ProfileSyncStatus>
    /** Mints a new token (the old one stops working); shown once, never stored client-side. */
    rotateToken: () => Promise<{ token: string }>
    revokeToken: () => Promise<ProfileSyncStatus>
    onChanged:   (cb: (s: ProfileSyncStatus) => void) => () => void
  }
  /** Web only: magiserver detects action prompts for the session (so it can push
   *  while the app is closed) and sends them here; the page doesn't scan for them
   *  itself. Absent on desktop, which detects locally. */
  actionPrompts?: {
    onShow:  (cb: (p: import('./lib/actionPrompt').PromptEvent & { context: string[]; test?: boolean }) => void) => () => void
    onClear: (cb: (key: string) => void) => () => void
    resolve: (key: string, outcome: 'sent' | 'dismissed' | 'not-a-prompt') => Promise<void>
    /** What this account may switch on: Discord needs an operator and a webhook. */
    caps:    () => Promise<{ discord: boolean }>
    /** Settings → "Send a test": a made-up prompt through the real path after
     *  `delayMs`. Resolves at once with what the server found. */
    test:    (delayMs: number) => Promise<{ pushReady: boolean; devices: number; pushOn: boolean; discord: boolean }>
  }
  holdings: {
    get:    () => Promise<import('./lib/holdings').HoldingsDoc>
    /** Replace one report; resolves to the whole document as it now stands. */
    put:    (report: {
      account: string; character: string
      kind: import('./lib/holdings').HoldingKind
      items: import('./lib/holdings').HoldingItem[]
    }) => Promise<import('./lib/holdings').HoldingsDoc>
    /** Forget a character, or (with no character) an account's family vault. */
    remove: (account: string, character?: string) => Promise<import('./lib/holdings').HoldingsDoc>
    onChanged: (cb: (doc: import('./lib/holdings').HoldingsDoc) => void) => () => void
  }
  map: {
    load:       () => Promise<MapDB>
    // Shipped room graph + baked coordinates, as raw JSON text. Absent on the web
    // client, and either field is null when that file wasn't packaged.
    dataset?:   () => Promise<{ rooms: string | null; layouts: string | null }>
    saveZone:   (zone: Zone) => Promise<void>
    deleteZone: (zoneId: string) => Promise<void>
    clear:      () => Promise<void>
    export:     (content: string, defaultName: string) => Promise<{ ok: boolean; path?: string; error?: string }>
    onZoneChanged: (cb: (zone: Zone) => void) => () => void
  }
  // Magiloom character-to-character messaging (separate from in-game speech). The
  // actor is the authenticated character; the server rejects these until connected.
  // Available on the web client; on desktop the handlers are absent until it grows a
  // messaging transport (gate real use on `messagingAvailable`, store/messaging.ts).
  contacts: {
    list:   () => Promise<MagiloomContactBook>
    add:    (name: string) => Promise<{ ok: boolean; error?: string; autoAccepted?: boolean }>
    accept: (name: string) => Promise<{ ok: boolean; error?: string }>
    deny:   (name: string) => Promise<{ ok: boolean }>
    remove: (name: string) => Promise<{ ok: boolean }>
    onPresence: (cb: (p: { name: string; online: boolean }) => void) => () => void
    onRequest:  (cb: (p: { name: string }) => void) => () => void
    onAdded:    (cb: (p: { name: string; online: boolean }) => void) => () => void
    onRemoved:  (cb: (p: { name: string }) => void) => () => void
  }
  msg: {
    history:  (peer: string) => Promise<MagiloomMessage[]>
    send:     (peer: string, body: string) => Promise<{ ok: boolean; error?: string; message?: MagiloomMessage }>
    markRead: (peer: string) => Promise<void>
    onReceived: (cb: (m: MagiloomMessage) => void) => () => void
  }
  // Daily rewards — WEB CLIENT ONLY (magiserver rewards-cron.ts). The server claims
  // login rewards and takes stock of inventory for this Magiloom account's saved DR
  // accounts at a chosen time. See components/ui/settings/RewardsTab.tsx.
  rewards?: {
    get: () => Promise<RewardsView>
    set: (patch: Partial<RewardsConfig>) => Promise<RewardsView>
    run: () => Promise<RewardsView>
  }
  // Scheduled server maintenance — WEB CLIENT ONLY. A Lich bump or a feature set on
  // magiserver merges (= redeploys = restarts) at an announced slot; this reads it,
  // and lets an admin hold it. See components/ui/MaintenanceBanner.tsx.
  maintenance?: {
    get:     () => Promise<MaintenanceState | null>
    /** Fires when the server's notice changes; re-read it with get(). Older servers
     *  never send it, and the poll still covers them. */
    onChanged?: (cb: () => void) => () => void
    setHold: (hold: boolean) => Promise<{ ok: boolean; error?: string; notice?: MaintenanceNotice | null }>
  }
  // Magiloom account — WEB CLIENT ONLY (the Electron preload omits it). Gate any
  // usage on `window.dr.account` being present. Signing in syncs a user's settings,
  // Lich profiles/custom scripts and avatars across their devices.
  account?: {
    // True when the server requires a signed-in account (mirrors MAGILOOM_REQUIRE_ACCOUNT);
    // the login UI shows a mandatory sign-in gate when set. Web only.
    required?:  () => boolean
    isSignedIn: () => boolean
    // True when only invited emails can create an account (the server's default).
    inviteOnly?: () => Promise<boolean>
    requestInvite?: (email: string, note: string) => Promise<{ ok: true } | { ok: false; error: string }>
    current:    () => Promise<MagiloomAccount | null>
    signUp:  (email: string, password: string) => Promise<AccountAuthResult>
    signIn:  (email: string, password: string) => Promise<AccountAuthResult>
    signOut: () => void
    // Paid watch mode.
    sessions: () => Promise<WatchSession[]>
    watch:    (conn: string) => void
    unwatch:  () => void
    /** Make a session this device's own (by conn), or start a fresh one (no conn). */
    adopt?:   (conn?: string) => void
    // Storage plan for the signed-in account, used by the log panels to say how long
    // logs survive. Null on desktop — those files are on the user's own disk and
    // nothing prunes them, so any retention warning there would be false.
    limits?:  () => Promise<TierLimitsInfo | null>
    /** Download the user-specific half of their Lich directory as a zip. Web only —
     *  on desktop those files are already on the user's own machine. */
    exportData?: (includeLogs?: boolean) => Promise<void>
  }
}

declare global {
  interface Window { dr: DrAPI }
  /** GET /maintenance on magiserver. `held` is only ever sent to admins. */
  interface MaintenanceNotice {
    /** A Lich bump (from/to set), or another server update (a feature set). Older
     *  servers only ever sent 'lich-update'. */
    kind:  'lich-update' | 'server-update'
    phase: 'scheduled' | 'held' | 'merging'
    /** Epoch ms of the merge; the restart follows within minutes. */
    at:    number
    from:  string | null
    to:    string | null
    /** server-update only: what's being installed, e.g. "Feature set 063." */
    title?: string
  }
  interface MaintenanceState {
    notice:  MaintenanceNotice | null
    /** The caller is a signed-in admin and may Hold / Resume. */
    canHold: boolean
  }
  // One game-output log file on disk, e.g. refia-2026-07-09.log (see main/log-store.ts).
  /** The signed-in account's storage plan. Null on desktop (nothing prunes local
   *  logs). `maxBytes` is the real bound — `maxDays` can be cut short by it. */
  interface TierLimitsInfo {
    tier: 'free' | 'paid'
    maxDays: number
    maxBytes: number
    choices: number[]
    effectiveDays: number
    /** >0 while a downgrade's previous, more generous limits are still honoured. */
    graceMs: number
    prevTier?: 'free' | 'paid'
  }
  interface LogFileEntry { name: string; char: string; day: string; size: number; mtime: number; events?: boolean }
  /** One Lich session log. `path` is the relative handle used to read or delete it;
   *  `xml` marks the raw stream, which is the half worth analyzing. */
  interface LichLogEntry {
    path: string; char: string; day: string; time: string
    size: number; mtime: number; xml: boolean
  }
  interface MagiloomAccount { id: string; email: string; tier: 'free' | 'paid' }
  // Character-to-character messaging wire shapes (mirror magiserver message-store.ts).
  interface MagiloomMessage { id: string; from: string; to: string; body: string; ts: number; read?: boolean; delivered?: boolean }
  interface MagiloomContactRef { name: string; since: number }
  interface MagiloomContactBook {
    contacts:   MagiloomContactRef[]
    pendingIn:  MagiloomContactRef[]
    pendingOut: MagiloomContactRef[]
    presence:   Record<string, boolean>
  }
  type AccountAuthResult =
    | { ok: true; account: MagiloomAccount; token: string }
    | { ok: false; error: string }
  /** GitHub → profiles sync status (magiserver profile-sync-store.ts). */
  interface ProfileSyncStatus {
    available:       boolean
    enabled:         boolean
    hasToken:        boolean
    tokenHint?:      string
    tokenCreatedAt?: number
    lastSync?:       { at: number; commit?: string; repo?: string; files: string[] }
    /** Files currently owned by the repo (read-only in Lantern), as
     *  "profiles/<name>" / "custom/<name>". Servers before custom/ sync sent bare
     *  profile names; isSyncedPath accepts both. */
    managed:         string[]
    /** HTTP origin the workflow posts to. */
    server:          string
  }
  /** Daily rewards settings (magiserver rewards-cron.ts). Times are in `tz`. */
  interface RewardsConfig {
    enabled:   boolean
    at:        string
    game:      string
    /** Included DR accounts, lower-case. */
    accounts:  string[]
    inventory: boolean
    changedAt: number
  }
  interface RewardsCharacterResult {
    name: string; status: 'ok' | 'skipped' | 'error'
    reward?: string; inv?: number; vault?: number; notes?: string[]; error?: string
  }
  interface RewardsAccountResult {
    account: string
    store: { ok: boolean; message: string; balance?: string }
    characters: RewardsCharacterResult[]
    error?: string
  }
  interface RewardsView {
    /** False when the server doesn't offer daily rewards. */
    available: boolean
    tz:        string
    games:     string[]
    config:    RewardsConfig
    /** DR accounts with a saved password — the ones that can be included. */
    saved:     string[]
    status: {
      lastRunDay: string | null; lastStartedAt: number | null; lastFinishedAt: number | null
      lastResult: 'ok' | 'partial' | 'error' | null; lastError: string | null
      accounts: RewardsAccountResult[]
      running: boolean; queued: boolean; progress: string | null; nextRun: number | null
    }
  }
  interface WatchSession { conn: string; charName: string; connected: boolean; current: boolean; /** this device's own session */ own: boolean }
}
export {}
