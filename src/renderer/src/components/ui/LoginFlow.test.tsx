import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LoginFlow } from './LoginFlow'
import { installDr, dr } from '../../test/fakeDr'

const BEACON = {
  id: 'b1',
  account: 'ACCT1',
  game: 'DR',
  instance: 'DR',
  instanceName: 'Prime',
  charId: 'c1',
  charName: 'Refia',
  lich: false,
  usedAt: 1,
}

function setup(settings: Record<string, unknown> = {}, auth: Record<string, unknown> = {}) {
  installDr({
    settings: { getAll: async () => settings },
    lich: { detectPath: async () => '' },
    auth: { getPassword: async () => '', ...auth },
  })
  const props = { onEnterGame: vi.fn(), onViewSession: vi.fn(), onOpenSettings: vi.fn() }
  render(<LoginFlow {...props} />)
  return props
}

describe('LoginFlow', () => {
  it('lands on sign-in with the last account filled in', async () => {
    setup({ accounts: [{ name: 'ACCT1' }], lastAccount: 'ACCT1' })
    expect(await screen.findByDisplayValue('ACCT1')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled() // no password yet
  })

  it('shows the login error and stays on the form', async () => {
    setup({}, { login: async () => ({ ok: false, error: 'Bad password' }) })
    await userEvent.type(screen.getByLabelText('Account name'), 'ACCT1')
    await userEvent.type(screen.getByLabelText('Password'), 'nope')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(dr('auth.login')).toHaveBeenCalledWith('ACCT1', 'nope')
    expect(await screen.findByText('Bad password')).toBeInTheDocument()
    expect(dr('auth.savePassword')).not.toHaveBeenCalled()
  })

  it("an account's forget button forgets the password without picking the account", async () => {
    setup({ accounts: [{ name: 'ACCT1', lastCharacter: 'Refia' }, { name: 'ACCT2' }] })
    await userEvent.click(await screen.findByRole('button', { name: 'Other accounts' }))
    expect(screen.getByText('Your accounts')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'Forget saved password' })[0]!)
    expect(dr('auth.forgetPassword')).toHaveBeenCalledWith('ACCT1')
    expect(screen.getByText('Your accounts')).toBeInTheDocument() // still on the list
  })

  it('picking an account returns to sign-in with it filled in', async () => {
    setup({ accounts: [{ name: 'ACCT1' }, { name: 'ACCT2' }] })
    await userEvent.click(await screen.findByRole('button', { name: 'Other accounts' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign in to ACCT2' }))
    expect(await screen.findByDisplayValue('ACCT2')).toBeInTheDocument()
  })

  it('a beacon can be forgotten without running it', async () => {
    setup({ loginPaths: [BEACON] })
    await userEvent.click(await screen.findByRole('tab', { name: 'Beacons' }))
    expect(screen.getByRole('tab', { name: 'Beacons' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'false')
    const row = screen.getByRole('button', { name: 'Enter the game as Refia' }).parentElement!
    await userEvent.click(within(row).getByRole('button', { name: 'Forget this beacon' }))
    await waitFor(() => expect(dr('settings.patch')).toHaveBeenCalledWith({ loginPaths: [] }))
    expect(dr('auth.login')).not.toHaveBeenCalled()
  })
})
