import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { controlReducer, EMPTY_CONTROL, type ControlMessage, type ControlState } from '../lib/missionControl'
import type { AvatarCrop } from '../lib/avatar'

export interface ControlPicture {
  src: string
  crop?: AvatarCrop
}

const reduce = (s: ControlState, m: ControlMessage): ControlState => controlReducer(s, m)

/** The live feed behind the mission control page, for as long as it is mounted. */
export function useMissionControl(): { state: ControlState; pictures: Record<string, ControlPicture>; reconnect: () => void } {
  const [state, dispatch] = useReducer(reduce, EMPTY_CONTROL)
  const [pictures, setPictures] = useState<Record<string, ControlPicture>>({})
  const [attempt, setAttempt] = useState(0)
  const handle = useRef<ReturnType<NonNullable<typeof window.dr.control>['open']> | null>(null)
  const asked = useRef(new Set<string>())

  useEffect(() => {
    const api = window.dr.control
    if (!api) return
    const h = api.open(dispatch)
    handle.current = h
    return () => {
      handle.current = null
      h.close()
    }
  }, [attempt])

  // Each character's picture, asked for once. Pictures don't come with the status
  // feed: that is sent every second and an avatar is up to 200 KB.
  const names = state.link === 'live' ? state.chars.map(c => c.name).join('|') : ''
  useEffect(() => {
    for (const name of names.split('|')) {
      if (!name || asked.current.has(name)) continue
      asked.current.add(name)
      void handle.current?.avatar(name).then(p => {
        if (p) setPictures(prev => ({ ...prev, [name]: p }))
      })
    }
  }, [names])

  const reconnect = useCallback(() => {
    dispatch({ type: 'link', link: 'connecting' })
    setAttempt(n => n + 1)
  }, [])
  return { state, pictures, reconnect }
}
