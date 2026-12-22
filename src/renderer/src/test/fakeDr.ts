import { vi, type Mock } from 'vitest'

// A stand-in for window.dr (the preload bridge on desktop, the WebSocket client on
// the web) for component tests. Give it only what a test cares about:
//
//   installDr({ settings: { getAll: async () => ({ accounts: [...] }) } })
//
// Anything not given is a recorded vi.fn: `on…` listeners return an unsubscribe
// function, every other call resolves to an empty array (safe to read properties
// from, map over or spread). A key given as `undefined` is absent, the way
// optional bridges (account, rewards, …) are on desktop.
// dr(path) returns the mock at a path, for assertions: dr('auth.forgetPassword').

type Tree = { [k: string]: unknown }

// Desktop by default: the bridges DrAPI marks optional (web/server-only) are absent.
const BASE: Tree = {
  app:           { platform: 'win32' },
  account:       undefined,
  actionPrompts: undefined,
  chargen:       undefined,
  maintenance:   undefined,
  profileSync:   undefined,
  rewards:       undefined,
}

const leaves = new Map<string, Mock>()

function leaf(path: string): Mock {
  let fn = leaves.get(path)
  if (!fn) {
    const name = path.slice(path.lastIndexOf('.') + 1)
    fn = /^on[A-Z]/.test(name) ? vi.fn(() => () => {}) : vi.fn(async () => [])
    leaves.set(path, fn)
  }
  return fn
}

function isPlain(v: unknown): v is Tree {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype
}

function node(given: Tree, path: string): Tree {
  return new Proxy(given, {
    get(target, key) {
      if (typeof key !== 'string') return undefined
      if (key === 'then') return undefined   // never look like a promise
      const p = path ? `${path}.${key}` : key
      if (key in target) {
        const v = target[key]
        if (typeof v === 'function') {
          if (!leaves.has(p)) leaves.set(p, vi.fn(v as (...a: unknown[]) => unknown))
          return leaves.get(p)
        }
        return isPlain(v) ? node(v, p) : v
      }
      // An unknown key one level down is a namespace (settings, auth, …); deeper, a call.
      return path ? leaf(p) : node({}, p)
    },
  })
}

function merge(a: Tree, b: Tree): Tree {
  const out: Tree = { ...a }
  for (const [k, v] of Object.entries(b)) out[k] = isPlain(v) && isPlain(a[k]) ? merge(a[k] as Tree, v) : v
  return out
}

export function installDr(overrides: Tree = {}): void {
  leaves.clear()
  ;(window as unknown as { dr: unknown }).dr = node(merge(BASE, overrides), '')
}

/** The recorded mock at a path, e.g. dr('settings.patch'). */
export function dr(path: string): Mock {
  const [ns, ...rest] = path.split('.')
  let v: unknown = (window as unknown as { dr: Tree }).dr[ns]
  for (const k of rest) v = (v as Tree)[k]
  return v as Mock
}
