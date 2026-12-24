import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Tooltip, hasReadableText } from './Tooltip'

const Icon = () => <svg data-testid="icon" />

describe('Tooltip', () => {
  it('names an icon-only button after its tip', () => {
    render(
      <Tooltip text="User Settings">
        <button>
          <Icon />
        </button>
      </Tooltip>,
    )
    expect(screen.getByRole('button', { name: 'User Settings' })).toBeInTheDocument()
  })

  it('names a glyph-only button after its tip', () => {
    render(
      <Tooltip text="Refresh">
        <button>↻</button>
      </Tooltip>,
    )
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
  })

  it('leaves a button with words of its own alone', () => {
    render(
      <Tooltip text="Signs you out of every device">
        <button>Sign out</button>
      </Tooltip>,
    )
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('keeps an explicit aria-label', () => {
    render(
      <Tooltip text="Minimize">
        <button aria-label="Minimize window">–</button>
      </Tooltip>,
    )
    expect(screen.getByRole('button', { name: 'Minimize window' })).toBeInTheDocument()
  })

  it('does not label plain text it wraps', () => {
    render(
      <Tooltip text="Synced from GitHub">
        <span>GitHub</span>
      </Tooltip>,
    )
    expect(screen.getByText('GitHub')).not.toHaveAttribute('aria-label')
  })
})

describe('hasReadableText', () => {
  it('tells words from glyphs and icons', () => {
    expect(hasReadableText('×')).toBe(false)
    expect(hasReadableText('🗑')).toBe(false)
    expect(hasReadableText(<Icon />)).toBe(false)
    expect(hasReadableText(['▸', <span key="a">Exits</span>])).toBe(true)
    expect(hasReadableText(<span aria-hidden>Hidden</span>)).toBe(false)
    expect(hasReadableText(3)).toBe(true)
  })
})
