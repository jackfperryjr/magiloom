import { atom } from 'jotai'

// Connection state, the multi-boxing (link/broadcast) switches, and the Genie-style
// automation classes. Split out of store/game.ts; re-exported from there.

// ── Connection ────────────────────────────────────────────────────────────────
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'
export const connectionStatusAtom = atom<ConnectionStatus>('disconnected')

// ── Multi-boxing / broadcast ("link") ──────────────────────────────────────────
// Both settings are per-WINDOW (each character runs as its own process), so they
// persist in localStorage (per-instance Chromium session dir) rather than the
// shared settings.json. linkMode: mirror everything I type to my other windows.
// broadcastReceive: let my other windows' broadcasts run in this one.
const LS_LINK = 'magiloom-link-mode'
const LS_RECV = 'magiloom-broadcast-receive'
const _lsBool = (k: string) => {
  try {
    return localStorage.getItem(k) === '1'
  } catch {
    return false
  }
}
const _lsSet = (k: string, v: boolean) => {
  try {
    localStorage.setItem(k, v ? '1' : '0')
  } catch {
    /* ignore */
  }
}

const _linkMode = atom<boolean>(_lsBool(LS_LINK))
export const linkModeAtom = atom(
  get => get(_linkMode),
  (_get, set, v: boolean) => {
    set(_linkMode, v)
    _lsSet(LS_LINK, v)
  },
)
const _broadcastReceive = atom<boolean>(_lsBool(LS_RECV))
export const broadcastReceiveAtom = atom(
  get => get(_broadcastReceive),
  (_get, set, v: boolean) => {
    set(_broadcastReceive, v)
    _lsSet(LS_RECV, v)
  },
)

// ── Automation classes (Genie-style on/off groups) ──────────────────────────────
// Per-character map of className → enabled. A class absent from the map (or true)
// is ON; only an explicit `false` disables its aliases/triggers/highlights. The
// loader (App) seeds this from charSettings; the `#class` command and the class
// toggle UI update it (and persist to charSettings.classes).
export const classStatesAtom = atom<Record<string, boolean>>({})
// The disabled subset, as a Set for cheap membership tests in the matchers.
export const disabledClassesAtom = atom(get => {
  const s = new Set<string>()
  for (const [k, v] of Object.entries(get(classStatesAtom))) if (v === false) s.add(k)
  return s
})
