import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { installDr } from '../../test/fakeDr'
import type { ControlEntry, ControlMessage } from '../../lib/missionControl'
import { MissionControl } from './MissionControl'

const entry = (conn: string, name: string, more: Partial<ControlEntry> = {}): ControlEntry => ({
  conn,
  name,
  connected: true,
  mode: 'scripted',
  scripts: [],
  activity: { text: 'Hunting', detail: 't2: Bows', since: Date.now() - 250_000 },
  t2: null,
  hunt: null,
  room: { name: 'The Crossing, Town Square', id: 1 },
  vitals: { health: 92, mana: 40 },
  hidden: false,
  invisible: false,
  dead: false,
  posture: 'Standing',
  rtUntil: null,
  castUntil: null,
  skills: [{ name: 'Bows', rank: 100, mind: 34, gained: 0.4 }],
  lines: ['A goblin falls dead.'],
  events: [],
  updatedAt: Date.now(),
  ...more,
})

function open(onClose?: () => void) {
  let push: (m: ControlMessage) => void = () => {}
  const close = vi.fn()
  installDr({
    app: { platform: 'web' },
    account: { isSignedIn: () => false },
    control: {
      open: (cb: (m: ControlMessage) => void) => {
        push = cb
        return { avatar: async () => null, close }
      },
    },
  })
  const view = render(<MissionControl onClose={onClose} />)
  return { ...view, close, feed: (m: ControlMessage) => act(() => push(m)) }
}

const phone = () =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    q =>
      ({
        matches: q.includes('768px'),
        media: q,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  )

describe('MissionControl', () => {
  it('shows each character and follows the feed', () => {
    const v = open()
    expect(screen.getByRole('status')).toHaveTextContent('Connecting')
    v.feed({ type: 'snapshot', entries: [entry('a', 'Refia'), entry('b', 'Jackreous', { mode: 'hand', activity: null })] })
    expect(screen.getByRole('status')).toHaveTextContent('2 characters online · 1 scripted · 1 by hand')
    const card = within(screen.getByRole('article', { name: 'Refia' }))
    expect(card.getByText('Hunting')).toBeInTheDocument()
    expect(card.getByText('t2: Bows · for 4 min')).toBeInTheDocument()
    expect(card.getByText('Town Square')).toBeInTheDocument()
    expect(card.getByText('locked')).toBeInTheDocument()
    expect(screen.getByText('Being played by hand')).toBeInTheDocument()

    v.feed({ type: 'remove', conn: 'b' })
    expect(screen.queryByRole('article', { name: 'Jackreous' })).not.toBeInTheDocument()
    expect(screen.getByText('Went offline.')).toBeInTheDocument()
    v.unmount()
    expect(v.close).toHaveBeenCalled()
  })

  it('raises what needs the player', () => {
    const v = open()
    v.feed({
      type: 'snapshot',
      entries: [entry('a', 'Refia', { dead: true, events: [{ at: Date.now(), level: 'urgent', kind: 'death', text: 'Died.' }] })],
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Refia: Died.')
    expect(screen.getByRole('status')).toHaveTextContent('1 needs you')
  })

  it('opens whoever needs you on a phone, and folds the rest', async () => {
    phone()
    const v = open(() => {})
    const error = { at: Date.now(), level: 'warn' as const, kind: 'error', text: 'burgle: broke' }
    v.feed({ type: 'snapshot', entries: [entry('a', 'Cathyrine'), entry('b', 'Refia', { events: [error] })] })
    expect(screen.getByRole('article', { name: 'Refia' })).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Cathyrine' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Cathyrine/ }))
    expect(screen.getByRole('article', { name: 'Cathyrine' })).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Refia' })).not.toBeInTheDocument()
  })

  it('asks for a sign-in when there is none', async () => {
    const v = open()
    v.feed({ type: 'link', link: 'signed-out' })
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
  })
})
