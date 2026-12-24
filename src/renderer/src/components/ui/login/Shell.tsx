import { useState, useEffect } from 'react'
import { Tooltip } from '../Tooltip'
import { LoginArt } from '../LoginArt'
import { IconArrowDownTray } from '../Icons'
import type { Screen } from './types'

// ─── Shell ────────────────────────────────────────────────────────────────────
// `wide` is the character generator's layout: the card doubles in width, the
// mascot slides from top-centre to the top-left corner, and the wordmark gives
// its place to the screen's own heading. All of it is CSS on .login-card-wide,
// so the same elements animate between the two states.
export function Shell({
  children,
  tabs,
  wide,
  notice,
  cancel,
}: {
  children: React.ReactNode
  tabs?: React.ReactNode
  wide?: boolean
  notice?: React.ReactNode
  cancel?: { label: string; busy: boolean; run: () => void }
}) {
  return (
    <div className={'login-screen' + (notice ? ' has-notice' : '')}>
      <LoginArt />
      <div className={'login-card' + (wide ? ' login-card-wide' : '')}>
        <img src="./icon.png" className="login-hero" alt="Lantern" />
        <div className="login-logo">LANTERN</div>
        {tabs}
        {/* The card is a fixed size, so screens never resize it as you switch
            tabs or step through the flow — the body scrolls instead. */}
        <div className="login-body">{children}</div>
        {cancel && (
          <button className="login-btn-secondary login-cancel" onClick={cancel.run} disabled={cancel.busy}>
            ✕ {cancel.label}
          </button>
        )}
      </div>
      <LoginUpdate />
      {notice}
    </div>
  )
}

// "Update available" on the login screen, bottom-right over the scene. Updates
// found while running (every web update; a desktop background poll) otherwise
// only show in the panel rail, which doesn't exist until a character is in game.
// A desktop launch-check update keeps its title-bar icon (App's UpdateIcon).
function LoginUpdate() {
  const [ready, setReady] = useState(false)
  useEffect(
    () =>
      window.dr.updater.onReady(info => {
        if (!info?.fromLaunch) setReady(true)
      }),
    [],
  )
  if (!ready) return null
  return (
    <div className="login-update">
      <Tooltip text="Update available — click to apply" placement="left">
        <button className="login-update-btn" onClick={() => window.dr.updater.install()} aria-label="Update available — click to apply">
          <IconArrowDownTray size={20} />
        </button>
      </Tooltip>
    </div>
  )
}

// ─── Lich update banner ───────────────────────────────────────────────────────
// A newer lich-5 release than the install in use. Desktop: the user's own Lich, so
// it names the in-game update command. Web: only admins get one (the server decides),
// and it points at the pending Dockerfile-bump PR, since players can't update the
// server's shared Lich. Dismissing hides it until the next release.
export type LichUpdate = NonNullable<Awaited<ReturnType<typeof window.dr.lich.updateInfo>>>
export const LICH_DISMISS_KEY = 'lantern-lich-update-dismissed'

export function readDismissed(): string {
  try {
    return localStorage.getItem(LICH_DISMISS_KEY) ?? ''
  } catch {
    return ''
  }
}

export function LichUpdateBanner({ info, onDismiss }: { info: LichUpdate; onDismiss: () => void }) {
  const open = (url: string) => {
    void window.dr.app.openExternal(url)
  }
  return (
    <div className="login-lich-update" role="status">
      <div className="login-lich-update-text">
        <span>
          {info.managed ? (
            <>
              Lich <b>{info.latest}</b> is out. The server runs {info.installed}.
            </>
          ) : (
            <>
              Lich <b>{info.latest}</b> is out. You have {info.installed}. In game, run <code>;lich5-update --update</code>.
            </>
          )}
        </span>
        <span className="login-lich-update-links">
          {info.managed && (
            <button className="login-link" onClick={() => open(info.managed!.prsUrl)}>
              Review the update PR
            </button>
          )}
          {info.url && (
            <button className="login-link" onClick={() => open(info.url)}>
              Release notes
            </button>
          )}
        </span>
      </div>
      <Tooltip text="Hide until the next Lich release">
        <button className="login-lich-update-close" onClick={onDismiss} aria-label="Dismiss">
          ✕
        </button>
      </Tooltip>
    </div>
  )
}

// ─── Landing tabs ─────────────────────────────────────────────────────────────
// Sign in (type an account) vs Beacons (one click down a remembered path).
// Settings rides along on the right — the login card is the only way in before a
// character exists, so it can't live behind the game UI.
export function TabBar({ tab, onTab, onSettings }: { tab: Screen; onTab: (s: Screen) => void; onSettings: () => void }) {
  return (
    <div className="login-tabs" role="tablist">
      <button className="login-tab" role="tab" aria-selected={tab === 'credentials'} onClick={() => onTab('credentials')}>
        Sign in
      </button>
      <button className="login-tab" role="tab" aria-selected={tab === 'beacons'} onClick={() => onTab('beacons')}>
        Beacons
      </button>
      <Tooltip text="Settings">
        <button className="login-tab-settings" onClick={onSettings} aria-label="Settings">
          ⚙
        </button>
      </Tooltip>
    </div>
  )
}

// Back always renders LAST in a screen so it lands at the bottom of the card.
export function Back({ onClick }: { onClick: () => void }) {
  return (
    <button className="login-btn-secondary login-back" onClick={onClick}>
      ← Back
    </button>
  )
}
