import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { useEscapeKey } from './useEscapeKey'

function Layer({ onEscape, active = true }: { onEscape: () => void; active?: boolean }) {
  useEscapeKey(onEscape, active)
  return null
}

describe('useEscapeKey', () => {
  it('closes only the topmost layer', () => {
    const below = vi.fn(),
      top = vi.fn()
    render(
      <>
        <Layer onEscape={below} />
        <Layer onEscape={top} />
      </>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(top).toHaveBeenCalledTimes(1)
    expect(below).not.toHaveBeenCalled()
  })

  it('an inactive layer is skipped', () => {
    const below = vi.fn(),
      top = vi.fn()
    render(
      <>
        <Layer onEscape={below} />
        <Layer onEscape={top} active={false} />
      </>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(below).toHaveBeenCalledTimes(1)
    expect(top).not.toHaveBeenCalled()
  })

  it('leaves Escape to a textarea being typed in', () => {
    const close = vi.fn()
    const { container } = render(
      <>
        <Layer onEscape={close} />
        <textarea />
      </>,
    )
    fireEvent.keyDown(container.querySelector('textarea')!, { key: 'Escape' })
    expect(close).not.toHaveBeenCalled()
  })

  it('ignores other keys and stops listening once unmounted', () => {
    const close = vi.fn()
    const { unmount } = render(<Layer onEscape={close} />)
    fireEvent.keyDown(document, { key: 'Enter' })
    unmount()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(close).not.toHaveBeenCalled()
  })
})
