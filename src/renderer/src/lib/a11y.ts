import type { KeyboardEvent } from 'react'

/** onKeyDown for an element given role="button" / "menuitem" / "link": Enter and
 *  Space activate it, as they would a real button. */
export function onActivateKey(activate: () => void) {
  return (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    activate()
  }
}
