import React from 'react'
import ReactDOM from 'react-dom/client'
import { installDr } from './dr'
import { installControlDr } from './controlDr'
import { setupPush } from './push'
import { startUpdateChecks } from './updater'
import { setupWakeLock } from './wakeLock'

function mount(App: React.ComponentType): void {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}

if (new URLSearchParams(window.location.search).has('control')) {
  // Mission control on its own page: no game connection at all. Pinned to a home
  // screen it must reopen here rather than on the game, hence its own manifest.
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', './manifest-control.webmanifest')
  installControlDr()
  startUpdateChecks()
  void import('../renderer/src/components/control/ControlApp').then(m => mount(m.default))
} else {
  // Install the WebSocket-backed window.dr BEFORE importing the app: App.tsx reads
  // window.dr.app.platform at module-evaluation time, so it must exist first. The
  // dynamic import guarantees that ordering.
  installDr()
  setupPush()
  startUpdateChecks()
  setupWakeLock()
  void import('../renderer/src/App').then(m => mount(m.default))
}
