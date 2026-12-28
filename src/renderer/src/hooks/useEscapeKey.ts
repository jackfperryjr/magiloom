import { useEffect } from 'react'
import { useLatest } from './useLatest'

// Escape closes the topmost open layer (dialog, popover, context menu) and only
// that one: layers register in mount order and a single document listener hands
// the key to the newest. Every layer that closes when its backdrop is clicked
// needs this too, as the keyboard way to do the same thing.

const stack: { current: () => void }[] = []

// Escape inside a multi-line editor (a textarea, the code editor) belongs to the
// editor, and closing a dialog from there could throw away what was being typed.
function inEditor(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return target.closest('textarea, [contenteditable="true"], .monaco-editor') !== null
}

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.defaultPrevented || inEditor(e.target)) return
  const top = stack[stack.length - 1]
  if (!top) return
  e.preventDefault()
  top.current()
}

/** Calls `onEscape` when Escape is pressed while this is the topmost layer.
 *  `active` false leaves the stack (a menu that is mounted but closed). */
export function useEscapeKey(onEscape: () => void, active = true): void {
  const ref = useLatest(onEscape)
  useEffect(() => {
    if (!active) return
    if (stack.length === 0) document.addEventListener('keydown', onKey)
    stack.push(ref)
    return () => {
      const i = stack.lastIndexOf(ref)
      if (i >= 0) stack.splice(i, 1)
      if (stack.length === 0) document.removeEventListener('keydown', onKey)
    }
  }, [active, ref])
}
