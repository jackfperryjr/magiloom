/**
 * Delivering a server event to the transport's listeners.
 *
 * `game:dataBatch` (asked for with batch=1, see config.wsUrl) is the attach replay
 * (room plus scrollback) in ONE message. It is fanned out to the ordinary game:data
 * listeners, all inside the single message handler, so React renders the refilled
 * screen once instead of once per chunk, and nothing downstream sees a difference.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- listeners take whatever each channel carries
type AnyFn = (...args: any[]) => void

export function deliverEvent(listeners: ReadonlyMap<string, ReadonlySet<AnyFn>>, channel: string, args: unknown[]): void {
  if (channel === 'game:dataBatch') {
    const [chunks, replayed] = args
    const set = listeners.get('game:data')
    if (set && Array.isArray(chunks)) for (const c of chunks) for (const cb of [...set]) cb(c, replayed)
    return
  }
  const set = listeners.get(channel)
  if (set) for (const cb of [...set]) cb(...args)
}
