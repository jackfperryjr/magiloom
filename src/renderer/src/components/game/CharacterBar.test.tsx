import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { installDr } from '../../test/fakeDr'
import { CharacterBar } from './CharacterBar'

const bar = (onControl?: () => void) => {
  const noop = () => {}
  return render(
    <CharacterBar
      charName="Refia"
      accountName=""
      status="connected"
      onHighlights={noop}
      onHoldings={noop}
      onControl={onControl}
      onSettings={noop}
      onDisconnect={noop}
      onConnect={noop}
    />,
  )
}
const signedIn = (yes: boolean) =>
  installDr({
    settings: { getAll: async () => ({}) },
    account: { isSignedIn: () => yes, current: async () => ({ id: '1', email: 'a@b.c', tier: 'free' }) },
  })
const openMenu = () => userEvent.click(screen.getByText('Refia'))

describe('CharacterBar menu', () => {
  it('opens mission control when signed in', async () => {
    signedIn(true)
    const onControl = vi.fn()
    bar(onControl)
    await openMenu()
    await userEvent.click(await screen.findByRole('button', { name: 'Mission control' }))
    expect(onControl).toHaveBeenCalled()
  })

  it('leaves it out when signed out', async () => {
    signedIn(false)
    bar(vi.fn())
    await openMenu()
    expect(screen.getByRole('button', { name: 'Account inventory' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mission control' })).not.toBeInTheDocument()
  })
})
