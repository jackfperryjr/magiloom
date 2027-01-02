import { wsUrl, setWatch, setReplay, connId, setConnId, requireAccount, httpBase, authToken } from './config'
import * as account from './auth'
import { enablePush } from './push'
import { webUpdater } from './updater'
import { deliverEvent } from './events'
import { openControl } from './control'

// App version, baked in at build time from package.json (vite.web.config.ts) — the
// same source the desktop ships. Avoids a manually-maintained server-side version var.
declare const __APP_VERSION__: string
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0'

// ── WebSocket transport ─────────────────────────────────────────────────────────
// Speaks the server's JSON envelope (see magiserver gateway.ts):
//   invoke → { t:'invoke', id, channel, args }  ← { t:'result', id, ok, result|error }
//   event  ← { t:'event', channel, args }
// and re-exposes it as the same `window.dr` API the Electron preload provides, so
// the React renderer runs unchanged against the remote server.

type AnyFn = (...args: any[]) => void // eslint-disable-line @typescript-eslint/no-explicit-any -- event listeners of every channel share one table

class Transport {
  private ws: WebSocket | null = null
  private nextId = 1
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>()
  private listeners = new Map<string, Set<AnyFn>>()
  private queue: string[] = [] // invokes buffered until the socket opens
  private opens = 0
  private retry: ReturnType<typeof setTimeout> | null = null
  /** When the socket last had to be RE-opened (epoch ms); 0 until the first drop. */
  reopenedAt = 0

  constructor() {
    this.connect()
  }

  private connect(): void {
    this.retry = null
    let ws: WebSocket
    try {
      ws = new WebSocket(wsUrl())
    } catch {
      this.retry = setTimeout(() => this.connect(), 1500)
      return
    }
    this.ws = ws
    ws.onopen = () => {
      setReplay(false)
      if (this.opens++ > 0) this.reopenedAt = Date.now()
      for (const m of this.queue) ws.send(m)
      this.queue = []
    }
    ws.onmessage = ev => this.onMessage(String(ev.data))
    ws.onclose = () => {
      this.ws = null
      // Settle in-flight invokes so callers don't hang; the server drops this
      // client's game session on close, so a reconnect starts fresh (re-login).
      for (const [, p] of this.pending) p.reject(new Error('connection closed'))
      this.pending.clear()
      // Queued invokes belong to those just-rejected promises. Left in place, they
      // were sent anyway on the next open — answers nobody was waiting for, and
      // e.g. a stale game:send landing in a fresh session.
      this.queue = []
      this.retry = setTimeout(() => this.connect(), 1500)
    }
    ws.onerror = () => {
      /* onclose fires next */
    }
  }

  private onMessage(raw: string): void {
    let msg: { t?: string; id?: number; ok?: boolean; result?: unknown; error?: string; channel?: string; args?: unknown[] }
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (msg.t === 'result' && typeof msg.id === 'number') {
      const p = this.pending.get(msg.id)
      if (!p) return
      this.pending.delete(msg.id)
      if (msg.ok) p.resolve(msg.result)
      else p.reject(new Error(msg.error || 'request failed'))
    } else if (msg.t === 'event' && msg.channel) {
      deliverEvent(this.listeners, msg.channel, msg.args ?? [])
    }
  }

  invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    const id = this.nextId++
    const payload = JSON.stringify({ t: 'invoke', id, channel, args })
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(payload)
      else this.queue.push(payload)
    })
  }

  /** Subscribe to an event channel; returns an unsubscribe fn (mirrors preload onX). */
  on(channel: string, cb: AnyFn): () => void {
    let set = this.listeners.get(channel)
    if (!set) {
      set = new Set()
      this.listeners.set(channel, set)
    }
    set.add(cb)
    return () => {
      set.delete(cb)
    }
  }

  /** Drop and immediately re-open the socket — used after sign-in/out so the server
   *  re-buckets this client under its new identity (?auth=). */
  reconnect(): void {
    const ws = this.ws
    this.ws = null
    // Silence the old socket completely: it keeps delivering until the close completes,
    // and after a session switch those lines belong to a different character.
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = null
      try {
        ws.close()
      } catch {
        /* already closing */
      }
    }
    // A retry already pending would open a second socket beside the one below.
    if (this.retry) {
      clearTimeout(this.retry)
      this.retry = null
    }
    for (const [, p] of this.pending) p.reject(new Error('reconnecting'))
    this.pending.clear()
    this.queue = [] // see onclose: these invokes' callers were just rejected
    this.connect()
  }
}

// ── Browser replacements for Electron-only main-process features ─────────────────

/** openTextFile → a hidden file input (used by the Genie map import). */
function pickTextFile(filters?: { name: string; extensions: string[] }[]): Promise<{ path: string; content: string } | null> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    if (filters?.length) input.accept = filters.flatMap(f => f.extensions.map(e => '.' + e)).join(',')
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      const reader = new FileReader()
      reader.onload = () => resolve({ path: file.name, content: typeof reader.result === 'string' ? reader.result : '' })
      reader.onerror = () => resolve(null)
      reader.readAsText(file)
    }
    input.click()
  })
}

/** map.export → a browser download instead of a native save dialog. */
function downloadFile(content: string, filename: string): Promise<{ ok: boolean; path?: string }> {
  try {
    const url = URL.createObjectURL(new Blob([content], { type: 'application/xml' }))
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return Promise.resolve({ ok: true, path: filename })
  } catch {
    return Promise.resolve({ ok: false })
  }
}

/** Build the `window.dr` object, mirroring src/preload/index.ts over WebSocket. */
export function installDr(): void {
  const t = new Transport()
  const dr = {
    settings: {
      getAll: () => t.invoke('settings:get-all'),
      patch: (p: object) => t.invoke('settings:patch', p),
      getChar: (name: string) => t.invoke('settings:get-char', name),
      patchChar: (name: string, partial: object) => t.invoke('settings:patch-char', name, partial),
    },
    avatar: {
      enabled: () => t.invoke('avatar:enabled'),
      get: (name: string) => t.invoke('avatar:get', name),
      publish: (charName: string, dataUrl: string) => t.invoke('avatar:publish', charName, dataUrl),
      remove: (charName: string) => t.invoke('avatar:delete', charName),
    },
    portrait: {
      generate: (name: string, prompt: string) => t.invoke('portrait:generate', name, prompt),
    },
    auth: {
      login: (account: string, password: string) => t.invoke('auth:login', account, password),
      selectInstance: (instanceCode: string) => t.invoke('auth:select-instance', instanceCode),
      selectCharacter: (characterId: string, characterName: string, accountName: string, useLich?: boolean) =>
        t.invoke('auth:select-character', characterId, characterName, accountName, useLich),
      savePassword: (account: string, password: string) => t.invoke('auth:save-password', account, password),
      getPassword: (account: string) => t.invoke('auth:get-password', account),
      forgetPassword: (account: string) => t.invoke('auth:forget-password', account),
      forgetAccount: (account: string) => t.invoke('auth:forget-account', account),
    },
    // DragonRealms' character generator. The server opens the generator socket and
    // relays it (magiserver session.ts); these never reject, because the creation
    // screen fires them without awaiting — a dropped connection or a server that
    // predates the feature must come back as an error it can show, not a hang.
    chargen: {
      start: () =>
        t.invoke('chargen:start').catch((e: unknown) => ({
          ok: false,
          error: /unknown channel/i.test(String(e))
            ? 'The server does not support character creation yet. Try again shortly.'
            : 'Lost the connection to the server. Go back and sign in again.',
        })),
      send: (line: string) => t.invoke('chargen:send', line).catch(() => {}),
      stop: () => t.invoke('chargen:stop').catch(() => {}),
      onConnected: (cb: () => void) => t.on('chargen:connected', cb),
      onData: (cb: (s: string) => void) => t.on('chargen:data', cb),
      onError: (cb: (m: string) => void) => t.on('chargen:error', cb),
      onClosed: (cb: () => void) => t.on('chargen:closed', cb),
    },
    lich: {
      detectPath: () => t.invoke('lich:detect-path'),
      updateInfo: () => t.invoke('lich:update-info'),
      getLog: () => t.invoke('lich:get-log'),
      stop: () => t.invoke('lich:stop'),
      launchSidecar: (charName: string) => t.invoke('lich:launch-sidecar', charName),
      listFiles: () => t.invoke('lich:list-files'),
      readFile: (rel: string) => t.invoke('lich:read-file', rel),
      writeFile: (rel: string, content: string) => t.invoke('lich:write-file', rel, content),
      deleteFile: (rel: string) => t.invoke('lich:delete-file', rel),
      // Lich's own session logs. On the web build these live server-side, so this is
      // the ONLY way to reach them — the desktop app can at least open the files.
      listLogs: (xmlOnly?: boolean) => t.invoke('lich:list-logs', xmlOnly),
      readLog: (rel: string) => t.invoke('lich:read-log', rel),
      deleteLog: (rel: string) => t.invoke('lich:delete-log', rel),
      onLog: (cb: (l: string) => void) => t.on('lich:log', cb),
      onStatus: (cb: (s: string) => void) => t.on('lich:status', cb),
      onError: (cb: (m: string) => void) => t.on('lich:error', cb),
    },
    logs: {
      list: () => t.invoke('logs:list'),
      read: (name: string) => t.invoke('logs:read', name),
      delete: (name: string) => t.invoke('logs:delete', name),
    },
    script: {
      list: () => t.invoke('script:list'),
      running: () => t.invoke('script:running'),
      defaultDir: () => t.invoke('script:default-dir'),
      run: (name: string, args: string[] = []) => t.invoke('script:run', name, args),
      stop: (id?: number) => t.invoke('script:stop', id),
      readFile: (name: string) => t.invoke('script:read-file', name),
      writeFile: (name: string, content: string) => t.invoke('script:write-file', name, content),
      deleteFile: (name: string) => t.invoke('script:delete-file', name),
      onOutput: (cb: (l: string) => void) => t.on('script:output', cb),
      onStatus: (cb: (s: unknown) => void) => t.on('script:status', cb),
    },
    app: {
      getVersion: () => Promise.resolve(APP_VERSION),
      openExternal: (url: string) => {
        window.open(url, '_blank', 'noopener')
        return Promise.resolve()
      },
      chooseFolder: () => Promise.resolve(null),
      chooseFile: () => Promise.resolve(null),
      openTextFile: (filters?: { name: string; extensions: string[] }[]) => pickTextFile(filters),
      platform: 'web',
    },
    // Desktop window chrome has no meaning in a browser tab — no-ops.
    window: {
      minimize: () => Promise.resolve(),
      toggleMaximize: () => Promise.resolve(),
      close: () => Promise.resolve(),
      isMaximized: () => Promise.resolve(false),
      onMaximizeChange: (_cb: (m: boolean) => void) => () => {},
    },
    // Web "auto-update": a version-check (updater.ts) drives the same indicator the
    // desktop uses; install() reloads to pick up the freshly deployed bundle. The DR
    // session is deliberately LEFT RUNNING across the reload — the server holds it
    // (persisted connId + grace/keepalive), so the fresh page reconnects with the same
    // conn and resumes straight back into the character instead of forcing a re-login.
    // (An earlier version disconnected here to land on login; that dropped the
    // character on every update, which is the opposite of what you want.)
    updater: webUpdater,
    game: {
      getStatus: () => t.invoke('game:get-status'),
      // The character the SERVER session is actually connected as — used on resume to
      // recover the true identity rather than trusting the client's saved lastCharacter.
      getChar: () => t.invoke('game:get-char'),
      disconnect: () => t.invoke('game:disconnect'),
      send: (d: string) => t.invoke('game:send', d),
      onData: (cb: (r: string, replayed?: boolean) => void) => t.on('game:data', cb),
      onSent: (cb: (cmd: string) => void) => t.on('game:sent', cb),
      onConnected: (cb: () => void) => t.on('game:connected', cb),
      onDisconnected: (cb: () => void) => t.on('game:disconnected', cb),
      onError: (cb: (e: string) => void) => t.on('game:error', cb),
      linkReopenedAt: () => t.reopenedAt,
    },
    map: {
      load: () => t.invoke('map:load'),
      saveZone: (zone: object) => t.invoke('map:save-zone', zone),
      deleteZone: (zoneId: string) => t.invoke('map:delete-zone', zoneId),
      clear: () => t.invoke('map:clear'),
      export: (content: string, defaultName: string) => downloadFile(content, defaultName),
      onZoneChanged: (cb: (zone: unknown) => void) => t.on('map:zone-changed', cb),
    },
    // GitHub → profiles sync (magiserver profile-sync-route.ts). `server` is added
    // here because only the web client knows the HTTP origin the workflow must call.
    profileSync: {
      status: async () => ({ ...((await t.invoke('profile-sync:status')) as object), server: httpBase() }),
      setEnabled: async (on: boolean) => ({ ...((await t.invoke('profile-sync:set-enabled', on)) as object), server: httpBase() }),
      rotateToken: () => t.invoke('profile-sync:rotate-token'),
      revokeToken: async () => ({ ...((await t.invoke('profile-sync:revoke-token')) as object), server: httpBase() }),
      onChanged: (cb: (s: unknown) => void) => t.on('profile-sync:changed', (s: unknown) => cb({ ...(s as object), server: httpBase() })),
    },
    actionPrompts: {
      onShow: (cb: (p: unknown) => void) => t.on('action-prompt:show', cb),
      onClear: (cb: (key: string) => void) => t.on('action-prompt:clear', cb),
      resolve: (key: string, outcome: string) => t.invoke('action-prompt:resolve', key, outcome),
      caps: () => t.invoke('action-prompt:caps'),
      test: (delayMs: number) => t.invoke('action-prompt:test', delayMs),
    },
    rewards: {
      get: () => t.invoke('rewards:get'),
      set: (patch: object) => t.invoke('rewards:set', patch),
      run: () => t.invoke('rewards:run'),
    },
    holdings: {
      get: () => t.invoke('holdings:get'),
      put: (report: object) => t.invoke('holdings:put', report),
      remove: (account: string, character?: string) => t.invoke('holdings:remove', account, character),
      onChanged: (cb: (doc: unknown) => void) => t.on('holdings:changed', cb),
    },
    broadcast: {
      send: (cmd: string) => t.invoke('broadcast:send', cmd),
      setReceive: (on: boolean) => t.invoke('broadcast:set-receive', on),
      onIncoming: (cb: (cmd: string) => void) => t.on('broadcast:incoming', cb),
    },
    // Character-to-character messaging (magiserver message-hub.ts). Actor identity is
    // the authenticated character, resolved server-side — never passed from here.
    contacts: {
      list: () => t.invoke('contacts:list'),
      add: (name: string) => t.invoke('contacts:add', name),
      accept: (name: string) => t.invoke('contacts:accept', name),
      deny: (name: string) => t.invoke('contacts:deny', name),
      remove: (name: string) => t.invoke('contacts:remove', name),
      onPresence: (cb: (p: { name: string; online: boolean }) => void) => t.on('contacts:presence', cb),
      onRequest: (cb: (p: { name: string }) => void) => t.on('contacts:request', cb),
      onAdded: (cb: (p: { name: string; online: boolean }) => void) => t.on('contacts:added', cb),
      onRemoved: (cb: (p: { name: string }) => void) => t.on('contacts:removed', cb),
    },
    msg: {
      history: (peer: string) => t.invoke('msg:history', peer),
      send: (peer: string, body: string) => t.invoke('msg:send', peer, body),
      markRead: (peer: string) => t.invoke('msg:mark-read', peer),
      onReceived: (cb: (m: unknown) => void) => t.on('msg:received', cb),
    },
    // Scheduled restart (Lich bump) — plain HTTP, not the gateway: it must answer
    // before any session exists (the login screen shows it) and to every viewer
    // alike. The auth token, when present, only adds admin extras (held + Hold).
    maintenance: {
      get: async () => {
        const tok = authToken()
        const res = await fetch(`${httpBase()}/maintenance`, tok ? { headers: { Authorization: 'Bearer ' + tok } } : {})
        if (!res.ok) return null // older server: no endpoint, no banner
        const d = (await res.json()) as { notice?: unknown; canHold?: boolean }
        return { notice: (d.notice ?? null) as never, canHold: !!d.canHold }
      },
      // The server says when the notice changes (a newly labelled PR, a hold, a merge
      // starting), so the banner re-reads it at once rather than at its next poll.
      onChanged: (cb: () => void) => t.on('maintenance:changed', cb),
      setHold: async (hold: boolean) => {
        try {
          const res = await fetch(`${httpBase()}/maintenance/hold`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + authToken() },
            body: JSON.stringify({ hold }),
          })
          return (await res.json()) as { ok: boolean; error?: string }
        } catch {
          return { ok: false, error: 'Could not reach the server.' }
        }
      },
    },
    // Mission control: every live character on the account, over its own socket.
    control: { open: openControl },
    // L4NT3RN account (web only — desktop's preload has no `account`, so the UI
    // gates on its presence). Signing in/out re-buckets the connection on the server,
    // so we reconnect the socket and re-point the push subscription afterward.
    account: {
      // Whether the app must be used signed-in (mirrors the server's enforcement).
      required: () => requireAccount(),
      isSignedIn: () => account.isSignedIn(),
      inviteOnly: () => account.signupInviteOnly(),
      requestInvite: (email: string, note: string) => account.requestInvite(email, note),
      current: () => account.currentAccount(),
      signUp: async (email: string, password: string) => {
        const r = await account.register(email, password)
        if (r.ok) {
          t.reconnect()
          void enablePush()
        }
        return r
      },
      signIn: async (email: string, password: string) => {
        const r = await account.login(email, password)
        if (r.ok) {
          t.reconnect()
          void enablePush()
        }
        return r
      },
      signOut: () => {
        account.logout()
        setWatch(null)
        t.reconnect()
        void enablePush()
      },
      // Paid watch mode: list this account's live sessions, and attach to / detach
      // from one (reconnects the socket with ?watch=, so the server mirrors that
      // session's stream to this client too instead of starting a fresh one).
      // `own` marks this device's own session, which is NOT `current` while watching.
      sessions: async () => ((await t.invoke('session:list')) as { conn: string }[]).map(s => ({ ...s, own: s.conn === connId() })),
      watch: (conn: string) => {
        setWatch(conn)
        setReplay(true)
        t.reconnect()
      },
      unwatch: () => {
        setWatch(null)
        setReplay(true)
        t.reconnect()
      },
      // Make another session this device's own — an existing one by conn, or (no conn)
      // a fresh, empty one — WITHOUT touching the one on screen, which keeps running.
      // How a second DR account gets its own session instead of replacing the first.
      adopt: (conn?: string) => {
        setConnId(conn ?? null)
        setWatch(null)
        setReplay(!!conn)
        t.reconnect()
      },
      // Storage plan — drives the retention control and the "download before this
      // expires" notice. Enforced server-side; this is only what to display.
      limits: () => t.invoke('account:limits'),
      // "Everything of mine" as a zip. Goes over HTTP, not the gateway: the payload
      // is binary and can run to hundreds of MB, which the WebSocket's JSON envelope
      // would have to base64 and hold in memory whole.
      exportData: async (includeLogs = true) => {
        const res = await fetch(`${httpBase()}/logs/export?logs=${includeLogs ? '1' : '0'}`, {
          headers: { Authorization: 'Bearer ' + authToken() },
        })
        if (!res.ok) throw new Error(res.status === 401 ? 'Sign in to export.' : 'Export failed.')
        const blob = await res.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `lantern-lich-${new Date().toISOString().slice(0, 10)}.zip`
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      },
    },
  }
  ;(window as unknown as { dr: typeof dr }).dr = dr
}
