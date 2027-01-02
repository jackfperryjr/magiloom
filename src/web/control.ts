import { authToken, controlUrl, httpBase } from './config'
import type { ControlEntry, ControlMessage } from '../renderer/src/lib/missionControl'

// ── Mission control's own connection ─────────────────────────────────────────────
// A second, read-only socket (`?control=1`, magiserver control-client.ts) beside the
// game's. It owns no game session, so watching every character here never starts,
// holds or disturbs one — and the standalone page can run without a game socket.

const RETRY_MIN = 1500
const RETRY_MAX = 30_000

export interface ControlAvatar {
  src: string
  crop?: { zoom: number; px: number; py: number }
}
export interface ControlHandle {
  /** A character's picture, or null (none set, offline, or an older server). */
  avatar: (name: string) => Promise<ControlAvatar | null>
  close: () => void
}

/** True when the server says the sign-in is no good (rather than being unreachable). */
async function signInRejected(): Promise<boolean> {
  try {
    const res = await fetch(`${httpBase()}/auth/me`, { headers: { authorization: `Bearer ${authToken()}` } })
    return res.status === 401
  } catch {
    return false
  }
}

export function openControl(onMessage: (m: ControlMessage) => void): ControlHandle {
  let ws: WebSocket | null = null
  let closed = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let wait = RETRY_MIN
  let nextId = 1
  const pending = new Map<number, { resolve: (v: unknown) => void }>()

  const again = () => {
    if (closed) return
    onMessage({ type: 'link', link: 'lost' })
    retry = setTimeout(connect, wait)
    wait = Math.min(wait * 2, RETRY_MAX)
  }

  function connect(): void {
    if (closed) return
    if (!authToken()) {
      onMessage({ type: 'link', link: 'signed-out' })
      return
    }
    let opened = false
    let sock: WebSocket
    try {
      sock = new WebSocket(controlUrl())
    } catch {
      again()
      return
    }
    ws = sock
    sock.onopen = () => {
      opened = true
      wait = RETRY_MIN
    }
    sock.onmessage = ev => {
      if (closed) return
      let msg: { t?: string; id?: number; ok?: boolean; result?: unknown; channel?: string; args?: unknown[] }
      try {
        msg = JSON.parse(String(ev.data))
      } catch {
        return
      }
      const a = msg.args ?? []
      if (msg.t === 'result' && typeof msg.id === 'number') {
        const p = pending.get(msg.id)
        if (!p) return
        pending.delete(msg.id)
        p.resolve(msg.ok ? msg.result : null)
      } else if (msg.channel === 'control:snapshot') {
        onMessage({ type: 'snapshot', entries: a[0] as ControlEntry[], serverNow: typeof a[1] === 'number' ? a[1] : undefined })
      } else if (msg.channel === 'control:update') {
        onMessage({ type: 'update', entry: a[0] as ControlEntry })
      } else if (msg.channel === 'control:remove') {
        onMessage({ type: 'remove', conn: String(a[0]) })
      }
    }
    sock.onclose = () => {
      ws = null
      for (const p of pending.values()) p.resolve(null)
      pending.clear()
      if (closed) return
      if (opened) {
        again()
        return
      }
      // Refused before it opened: a browser can't tell a 401 from a dead server.
      void signInRejected().then(bad => {
        if (closed) return
        if (bad) onMessage({ type: 'link', link: 'signed-out' })
        else again()
      })
    }
  }
  connect()

  return {
    avatar: name =>
      new Promise(resolve => {
        if (ws?.readyState !== WebSocket.OPEN) {
          resolve(null)
          return
        }
        const id = nextId++
        pending.set(id, { resolve: v => resolve((v as ControlAvatar | null) ?? null) })
        ws.send(JSON.stringify({ t: 'invoke', id, channel: 'control:avatar', args: [name] }))
      }),
    close: () => {
      closed = true
      clearTimeout(retry)
      ws?.close()
    },
  }
}
