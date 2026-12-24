import { useCallback, useEffect, useRef, useState } from 'react'

/** A value that shows for `ms` and then falls back to `empty`: "Saved", "Copied".
 *  Each flash restarts the clock, so a second message isn't wiped early by the first
 *  one's timer, and the timer dies with the component. */
export function useFlash<T>(empty: T, ms: number): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(empty)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const flash = useCallback(
    (next: T) => {
      setValue(next)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setValue(empty), ms)
    },
    [empty, ms],
  )
  return [value, flash]
}
