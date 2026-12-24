import { IconExclamationTriangle, IconArrowDownTray } from './Icons'
import { Tooltip } from './Tooltip'

// ── Title-bar icons (offline + launch-time update) ───────────────────────────
// The red triangle means "no internet connection" (driven by navigator.onLine).
// An update found by the desktop's initial LAUNCH check shows here as a clickable
// download icon (the classic desktop spot). Updates found later while running —
// a background poll, or any web-build check — go to the panel rail instead (see
// PanelSidebar). Offline wins if both are true (can't update while offline).
export function UpdateIcon({ offline, updateReady }: { offline: boolean; updateReady: boolean }) {
  if (offline)
    return (
      <Tooltip text="No internet connection">
        <button className="update-icon-btn update-error" disabled aria-label="Offline">
          <IconExclamationTriangle size={15} />
        </button>
      </Tooltip>
    )
  if (updateReady)
    return (
      <Tooltip text="Update available — click to apply">
        <button
          className="update-icon-btn update-available"
          aria-label="Update available — click to apply"
          onClick={() => window.dr.updater.install()}
        >
          <IconArrowDownTray size={15} />
        </button>
      </Tooltip>
    )
  return null
}

// Brief web-only splash shown at startup while AppInner waits to learn whether the
// server still holds this client's live DR session (see the resume effect below).
export function ResumeSplash() {
  return (
    <div className="resume-splash">
      <div className="resume-splash-spinner" aria-hidden="true" />
      <div className="resume-splash-text">Resuming…</div>
    </div>
  )
}
