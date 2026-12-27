import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HighlightsModal } from './HighlightsModal'
import { installDr, dr } from '../../test/fakeDr'

function setup(settings: Record<string, unknown> = {}) {
  installDr({ settings: { getAll: async () => settings, getChar: async () => ({}) } })
  const onClose = vi.fn()
  render(<HighlightsModal onClose={onClose} />)
  return { onClose }
}

describe('HighlightsModal', () => {
  it('adds a highlight and saves it to the shared set', async () => {
    const { onClose } = setup()
    expect(await screen.findByText('No highlights yet. Add one below.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '+ Add highlight' }))
    await userEvent.type(screen.getByPlaceholderText('text or /regex/'), 'Refia')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(dr('settings.patch')).toHaveBeenCalledTimes(1)
    const saved = dr('settings.patch').mock.calls[0]![0] as { highlights: { pattern: string }[] }
    expect(saved.highlights.map(h => h.pattern)).toEqual(['Refia'])
    expect(onClose).toHaveBeenCalled()
  })

  it('Cancel and Escape close without saving', async () => {
    const { onClose } = setup({
      highlights: [{ id: 'a', pattern: 'orc', isRegex: false, color: '#f00', bgcolor: '', bold: false, enabled: true }],
    })
    expect(await screen.findByDisplayValue('orc')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(dr('settings.patch')).not.toHaveBeenCalled()
  })

  it('colour swatches are radios that the keyboard can pick', async () => {
    setup({ highlights: [{ id: 'a', pattern: 'orc', isRegex: false, color: '', bgcolor: '', bold: false, enabled: true }] })
    await screen.findByDisplayValue('orc')
    // The swatches live in the row's options; open them.
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    const groups = screen.getAllByRole('radiogroup')
    const first = groups[0]!
    const radios = Array.from(first.querySelectorAll<HTMLElement>('[role="radio"]'))
    expect(radios[0]).toHaveAttribute('aria-checked', 'true') // "None" is the current value
    radios[1]!.focus()
    await userEvent.keyboard('{Enter}')
    expect(radios[1]).toHaveAttribute('aria-checked', 'true')
  })
})
