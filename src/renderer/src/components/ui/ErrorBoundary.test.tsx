import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { ErrorBoundary } from './ErrorBoundary'

let explode = true
function Bomb() {
  if (explode) throw new Error('bad game line')
  return <div>panel content</div>
}

// React re-dispatches a render error as a window 'error' event, which jsdom prints
// in full. These errors are the point of the test, so keep them out of the output.
const quiet = (e: ErrorEvent) => e.preventDefault()
beforeAll(() => window.addEventListener('error', quiet))
afterAll(() => window.removeEventListener('error', quiet))

describe('ErrorBoundary', () => {
  it('contains a panel crash and leaves its siblings running', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    explode = true
    render(
      <>
        <ErrorBoundary name="Room" variant="panel">
          <Bomb />
        </ErrorBoundary>
        <div>game output</div>
      </>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Room stopped working')
    expect(screen.getByRole('alert')).toHaveTextContent('bad game line')
    expect(screen.getByText('game output')).toBeInTheDocument()
  })

  it('Try again remounts the panel', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    explode = true
    render(
      <ErrorBoundary name="Room" variant="panel">
        <Bomb />
      </ErrorBoundary>,
    )
    explode = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('panel content')).toBeInTheDocument()
  })

  it('a crashed dialog can be closed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    explode = true
    function Host() {
      const [open, setOpen] = useState(true)
      return open ? (
        <ErrorBoundary name="Settings" variant="modal" onClose={() => setOpen(false)}>
          <Bomb />
        </ErrorBoundary>
      ) : (
        <div>closed</div>
      )
    }
    render(<Host />)
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Settings hit a problem')
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByText('closed')).toBeInTheDocument()
  })

  it('the app fallback offers a reload', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    explode = true
    render(
      <ErrorBoundary name="Lantern" variant="app">
        <Bomb />
      </ErrorBoundary>,
    )
    expect(screen.getByText('Lantern hit a problem')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })
})
