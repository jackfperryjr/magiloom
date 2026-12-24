import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AccountSignInModal } from './AccountSignInModal'
import { installDr, dr } from '../../test/fakeDr'

const ACCOUNT = { id: 'u1', email: 'a@example.com' }

function setup(signIn: (e: string, p: string) => Promise<unknown>) {
  installDr({ account: { signIn, signUp: signIn, inviteOnly: async () => false } })
  const onClose = vi.fn(),
    onSignedIn = vi.fn()
  render(<AccountSignInModal onClose={onClose} onSignedIn={onSignedIn} />)
  return { onClose, onSignedIn }
}

describe('AccountSignInModal', () => {
  it('signs in with the typed email and password', async () => {
    const { onSignedIn } = setup(async () => ({ ok: true, account: ACCOUNT }))
    const signIn = screen.getByRole('button', { name: 'Sign in' })
    expect(signIn).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'hunter2')
    await userEvent.click(signIn)
    expect(dr('account.signIn')).toHaveBeenCalledWith('a@example.com', 'hunter2')
    expect(onSignedIn).toHaveBeenCalledWith(ACCOUNT)
  })

  it('shows the server error and stays open', async () => {
    const { onSignedIn, onClose } = setup(async () => ({ ok: false, error: 'Wrong password' }))
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'nope{Enter}')
    expect(await screen.findByText('Wrong password')).toBeInTheDocument()
    expect(onSignedIn).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('switches to create-account mode', async () => {
    setup(async () => ({ ok: true, account: ACCOUNT }))
    await userEvent.click(screen.getByRole('button', { name: 'New here? Create an account' }))
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument()
  })

  it('Escape closes it', () => {
    const { onClose } = setup(async () => ({ ok: true, account: ACCOUNT }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
