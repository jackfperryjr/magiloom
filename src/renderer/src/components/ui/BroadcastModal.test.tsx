import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'jotai'
import { BroadcastModal } from './BroadcastModal'

describe('BroadcastModal', () => {
  it('toggles are labelled checkboxes, and Escape closes it', async () => {
    const onClose = vi.fn()
    render(
      <Provider>
        <BroadcastModal charName="Refia" onClose={onClose} />
      </Provider>,
    )
    const link = screen.getByRole('checkbox', { name: /Link mode/ })
    expect(link).not.toBeChecked()
    await userEvent.click(link)
    expect(link).toBeChecked()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
