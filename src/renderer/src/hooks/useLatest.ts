import { useLayoutEffect, useRef } from 'react'

/**
 * A ref that always holds the latest `value`, for callbacks that outlive the render
 * they were made in (window listeners, timers, a registry entry). Written in a layout
 * effect rather than during render, so a render React throws away can't leave it
 * pointing at a value that never committed; layout effects run before any effect, so
 * every effect and listener sees the committed value.
 *
 * Read it from effects and event handlers only, never during render.
 */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value)
  useLayoutEffect(() => {
    ref.current = value
  })
  return ref
}
