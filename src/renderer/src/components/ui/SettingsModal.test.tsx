import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'jotai'
import { SettingsModal } from './SettingsModal'
import { installDr, dr } from '../../test/fakeDr'

function setup() {
  installDr({
    settings: { getAll: async () => ({}), getChar: async () => ({}) },
    app: { platform: 'win32', getVersion: async () => '1.2.3' },
  })
  const onClose = vi.fn()
  render(
    <Provider>
      <SettingsModal onClose={onClose} />
    </Provider>,
  )
  return { onClose }
}

describe('SettingsModal', () => {
  it('opens on General and switches tabs from the rail', async () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument()
    expect(await screen.findByText('v1.2.3')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(await screen.findByText('Lines marked Not a prompt')).toBeInTheDocument()
  })

  it('search finds a setting and Enter jumps to its tab', async () => {
    setup()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search settings' }), 'not a prompt')
    expect(screen.getByRole('button', { name: /Lines marked Not a prompt/ })).toBeInTheDocument()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByText('Lines marked Not a prompt')).toBeInTheDocument()
  })

  it('Escape clears a search first, then closes without saving', async () => {
    const { onClose } = setup()
    const box = screen.getByRole('searchbox', { name: 'Search settings' })
    await userEvent.type(box, 'font')
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(box).toHaveValue('')
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(dr('settings.patch')).not.toHaveBeenCalled()
  })

  it('Save writes the settings and closes', async () => {
    const { onClose } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(dr('settings.patch')).toHaveBeenCalled()
  })
})
