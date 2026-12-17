// Mounts the REAL Lantern App for docs screenshots: index.html mocks window.dr as a
// web client whose server already holds a live session, so App skips login, then
// this feeds stream.ts (an invented StormFront session) through the real parser.
// Run: npm run screenshots
import { createRoot } from 'react-dom/client'
import App from '../../src/renderer/src/App'
import { STREAM } from './stream'

type Cb = (...a: unknown[]) => void
const cbs = (key: string): Cb[] => (window as unknown as { __cbs: Record<string, Cb[]> }).__cbs[key] ?? []

createRoot(document.getElementById('root')!).render(<App />)

setTimeout(() => {
  for (const cb of cbs('game.onConnected')) cb()
  let i = 0
  const tick = () => {
    if (i >= STREAM.length) return
    for (const cb of cbs('game.onData')) cb(STREAM[i++] + '\n', false)
    setTimeout(tick, 30)
  }
  tick()
}, 800)
