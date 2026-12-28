import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { CommandInput } from './CommandInput'

function setup() {
  const onSend = vi.fn()
  const view = render(<CommandInput onSend={onSend} onEcho={() => {}} />)
  const input = view.container.querySelector('input')!
  const send = (text: string): void => {
    fireEvent.change(input, { target: { value: text } })
    fireEvent.keyDown(input, { key: 'Escape' }) // close suggestions so Enter sends what was typed
    fireEvent.keyDown(input, { key: 'Enter' })
  }
  return { input, onSend, send }
}

describe('CommandInput history', () => {
  it('ArrowUp/ArrowDown walk back through what was sent, newest first', () => {
    const { input, onSend, send } = setup()
    send('look')
    send('exp')
    expect(onSend.mock.calls.map(c => c[0])).toEqual(['look', 'exp'])
    expect(input.value).toBe('')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input.value).toBe('exp')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input.value).toBe('look')
    fireEvent.keyDown(input, { key: 'ArrowUp' }) // stops at the oldest
    expect(input.value).toBe('look')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input.value).toBe('exp')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input.value).toBe('')
  })

  it('a sent command is offered as a suggestion straight away', () => {
    const { input, send } = setup()
    send('stance shield')
    fireEvent.change(input, { target: { value: 'stance s' } })
    const items = [...document.querySelectorAll('.cmd-suggest-item')].map(el => el.textContent)
    expect(items.some(t => t?.includes('stance shield'))).toBe(true)
  })
})
