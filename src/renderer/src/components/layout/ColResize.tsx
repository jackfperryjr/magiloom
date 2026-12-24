import { useEffect, useRef } from 'react'

// ── Horizontal resize between game col and sidebar ────────────────────────────
export function ColResize({ onDrag }: { onDrag: (dx: number) => void }) {
  const lastX = useRef(0)
  const onDragRef = useRef(onDrag)
  useEffect(() => {
    onDragRef.current = onDrag
  }, [onDrag])

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    lastX.current = e.clientX
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const move = (ev: MouseEvent) => {
      onDragRef.current(ev.clientX - lastX.current)
      lastX.current = ev.clientX
    }
    const up = () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // A focusable separator: arrow keys move it as dragging does (Shift for bigger steps).
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 80 : 20
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onDragRef.current(-step)
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      onDragRef.current(step)
    }
  }

  // A focusable separator is the WAI-ARIA window-splitter widget; jsx-a11y counts
  // every separator as static, so its two rules don't apply here.
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a focusable separator is the WAI-ARIA window splitter
    <div
      className="col-resize-handle"
      role="separator"
      aria-orientation="vertical"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the splitter is focusable by design (arrow keys resize)
      tabIndex={0}
      onMouseDown={onMouseDown}
      onKeyDown={onKeyDown}
      aria-label="Resize the side panels"
    />
  )
}

// ── Game layout ───────────────────────────────────────────────────────────────
