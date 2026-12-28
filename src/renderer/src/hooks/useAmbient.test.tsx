import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'
import { useDwell, useFadeMount } from './useAmbient'

afterEach(() => {
  vi.useRealTimers()
})

function Fade({ next, onState }: { next: string | null; onState: (s: { shown: string | null; hidden: boolean }) => void }) {
  onState(useFadeMount(next, 500))
  return null
}

describe('useFadeMount', () => {
  it('shows a new value in the same commit, fades in on the next frames, fades out then unmounts', () => {
    vi.useFakeTimers()
    const seen: { shown: string | null; hidden: boolean }[] = []
    const onState = (s: { shown: string | null; hidden: boolean }): void => void seen.push(s)
    const { rerender } = render(<Fade next={null} onState={onState} />)
    expect(seen.at(-1)).toEqual({ shown: null, hidden: true })

    rerender(<Fade next="rain" onState={onState} />)
    expect(seen.at(-1)).toEqual({ shown: 'rain', hidden: true }) // painted hidden first
    act(() => {
      vi.advanceTimersByTime(50) // two animation frames
    })
    expect(seen.at(-1)).toEqual({ shown: 'rain', hidden: false })

    rerender(<Fade next={null} onState={onState} />)
    expect(seen.at(-1)).toEqual({ shown: 'rain', hidden: true }) // fading out, still mounted
    act(() => {
      vi.advanceTimersByTime(499)
    })
    expect(seen.at(-1)?.shown).toBe('rain')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(seen.at(-1)).toEqual({ shown: null, hidden: true })
  })
})

function Dwell({ value, onValue, urgent }: { value: string; onValue: (v: string) => void; urgent?: (n: string, p: string) => boolean }) {
  onValue(useDwell(value, 1000, urgent))
  return null
}

describe('useDwell', () => {
  it('applies the first change at once, then holds later ones until they settle', () => {
    vi.useFakeTimers()
    let v = ''
    const onValue = (x: string): void => void (v = x)
    const { rerender } = render(<Dwell value="a" onValue={onValue} />)
    expect(v).toBe('a')
    rerender(<Dwell value="b" onValue={onValue} />)
    expect(v).toBe('b') // first real change: immediate
    rerender(<Dwell value="c" onValue={onValue} />)
    expect(v).toBe('b')
    act(() => {
      vi.advanceTimersByTime(999)
    })
    expect(v).toBe('b')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(v).toBe('c')
  })

  it('an urgent transition skips the wait, using the latest callback', () => {
    vi.useFakeTimers()
    let v = ''
    const onValue = (x: string): void => void (v = x)
    const { rerender } = render(<Dwell value="a" onValue={onValue} urgent={() => false} />)
    rerender(<Dwell value="b" onValue={onValue} urgent={() => false} />) // first change
    rerender(<Dwell value="dead" onValue={onValue} urgent={n => n === 'dead'} />)
    expect(v).toBe('dead')
  })
})
