// Tab-memory watchdog: reload the web client, quietly, before a leaking tab can
// starve the rest of the machine.
//
// A reload is free on the web: the game session (and any running .cmd script) lives
// on magiserver, and the room/exp/hands snapshot rides localStorage across it — the
// same reload-without-reconnect a web update does. So the policy is simply "reload
// the next time the player looks away" once either trigger trips:
//
//   • the JS heap is over 1 GB (or half the browser's limit, if that's smaller).
//     A healthy session sits around 40 MB. Chrome/Edge only — performance.memory.
//   • the page has been open for 24 hours. This one covers what the heap reading
//     can't: Firefox/Safari, and growth outside the JS heap (DOM, GPU, images).
//
// It never reloads in front of the player. If the heap is critical while they're
// looking, they get one line in the game window instead.
//
// History: set 232 shipped this with a memory recorder and a Settings → Memory tab;
// 233 removed all of it once the actual leak (the React DevTools extension) was
// found. This is the reload alone, back as a safety net.
//
// Web build on a computer only. The Electron app keeps its session in the main
// process, so a self-reload there isn't free; phones are out by request. "Phone" is
// judged by the device (coarse pointer + small SCREEN), not the viewport.

export const WATCHDOG_MB = 1024
export const MAX_PAGE_AGE_MS = 24 * 3600_000
/** No watchdog reload this soon after a page load — a guard against reload loops. */
export const WATCHDOG_GRACE_MS = 20 * 60_000
const CHECK_EVERY_MS = 60_000

export type WatchdogAction = 'ok' | 'reload' | 'defer' | 'warn'

export function watchdogThreshold(limitMB: number | null): number {
  return limitMB ? Math.min(WATCHDOG_MB, limitMB * 0.5) : WATCHDOG_MB
}

export function watchdogDecision(heapMB: number | null, limitMB: number | null, hidden: boolean, sinceBootMs: number): WatchdogAction {
  const heapHigh = heapMB !== null && heapMB >= watchdogThreshold(limitMB)
  const tooOld = sinceBootMs >= MAX_PAGE_AGE_MS
  if (!heapHigh && !tooOld) return 'ok'
  if (sinceBootMs < WATCHDOG_GRACE_MS) return 'defer'
  if (hidden) return 'reload'
  // Visible: never yank the page. Only speak up if the heap is near the edge.
  const critical = limitMB ? limitMB * 0.75 : WATCHDOG_MB * 1.5
  return heapMB !== null && heapMB >= critical ? 'warn' : 'defer'
}

const toMB = (bytes: number): number => Math.round(bytes / 1e5) / 10

interface ChromeMemory {
  usedJSHeapSize: number
  jsHeapSizeLimit: number
}

export function memoryWatchdogSupported(): boolean {
  if (window.dr?.app?.platform !== 'web') return false
  const phone = window.matchMedia?.('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600
  return !phone
}

let started = false

/** Start once per page load (from App). A no-op off the desktop web build.
 *  @param onWarn  called at most once per page load, with the heap in MB */
export function startMemoryWatchdog({ onWarn }: { onWarn: (heapMB: number) => void }): void {
  if (started || !memoryWatchdogSupported()) return
  started = true
  const bootAt = Date.now()
  let warned = false

  const check = (): void => {
    try {
      const mem = (performance as unknown as { memory?: ChromeMemory }).memory
      const heap = mem ? toMB(mem.usedJSHeapSize) : null
      const limit = mem ? toMB(mem.jsHeapSizeLimit) : null
      const action = watchdogDecision(heap, limit, document.visibilityState === 'hidden', Date.now() - bootAt)
      if (action === 'reload') {
        console.info(`[memory] watchdog reload (heap ${heap ?? '?'} MB, open ${Math.round((Date.now() - bootAt) / 60_000)} min)`)
        window.location.reload()
      } else if (action === 'warn' && !warned && heap !== null) {
        warned = true
        onWarn(heap)
      }
    } catch {
      /* best-effort; must never take the client down */
    }
  }
  window.setInterval(check, CHECK_EVERY_MS)
  // Reload the moment the player looks away, not up to a minute later.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') check()
  })
}
