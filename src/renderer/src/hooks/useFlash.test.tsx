import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useFlash } from './useFlash'

describe('useFlash', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows a value, then falls back', () => {
    const { result } = renderHook(() => useFlash('', 2500))
    act(() => result.current[1]('Saved'))
    expect(result.current[0]).toBe('Saved')
    act(() => {
      vi.advanceTimersByTime(2500)
    })
    expect(result.current[0]).toBe('')
  })

  it("doesn't let the first flash's timer cut the second one short", () => {
    const { result } = renderHook(() => useFlash('', 2500))
    act(() => result.current[1]('Saved'))
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    act(() => result.current[1]('Deleted'))
    act(() => {
      vi.advanceTimersByTime(1000)
    }) // the first timer would have fired here
    expect(result.current[0]).toBe('Deleted')
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(result.current[0]).toBe('')
  })

  it('stops its timer on unmount', () => {
    const { result, unmount } = renderHook(() => useFlash(false, 1500))
    act(() => result.current[1](true))
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
