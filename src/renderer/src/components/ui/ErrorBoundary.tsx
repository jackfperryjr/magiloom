import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import s from './ErrorBoundary.module.css'

// A render error anywhere under a React root unmounts the whole tree: one panel
// throwing on a malformed game line would leave the player staring at a blank
// window mid-hunt. These boundaries contain the damage at three sizes:
//
//   • 'app'   — the last line, around everything. Offers a reload.
//   • 'panel' — one sidebar panel, pop-out or the game output. The rest of the
//               client keeps running; Try again remounts just that panel.
//   • 'modal' — a dialog. Close dismisses it (onClose), Try again remounts it.
//
// Effects, event handlers and async code don't reach a boundary (React only
// catches errors thrown while rendering), so this is about bad data meeting a
// component, which is the failure that blanks the screen.

export type BoundaryVariant = 'app' | 'panel' | 'modal'

interface Props {
  /** What crashed, for the log and the fallback text ("Room", "Settings"). */
  name: string
  variant: BoundaryVariant
  /** Modal variant: dismisses the dialog that crashed. */
  onClose?: () => void
  children: ReactNode
}

interface State {
  error: Error | null
  resets: number
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resets: 0 }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`[boundary] ${this.props.name} crashed:`, error, info.componentStack)
  }

  private reset = (): void => {
    // A new key on the wrapper remounts the children from scratch, so state that
    // led to the crash isn't reused.
    this.setState(s => ({ error: null, resets: s.resets + 1 }))
  }

  render(): ReactNode {
    const { error, resets } = this.state
    if (!error) return <ErrorScope key={resets}>{this.props.children}</ErrorScope>
    return <CrashFallback {...this.props} error={error} onRetry={this.reset} />
  }
}

function ErrorScope({ children }: { children: ReactNode }) {
  return <>{children}</>
}

function details(name: string, error: Error): string {
  return `${name}: ${error.name}: ${error.message}\n${error.stack ?? ''}`.trim()
}

function CopyDetails({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="login-btn-secondary"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => setCopied(true))
      }}
    >
      {copied ? 'Copied' : 'Copy details'}
    </button>
  )
}

function CrashFallback({ name, variant, onClose, error, onRetry }: Props & { error: Error; onRetry: () => void }) {
  const text = details(name, error)

  if (variant === 'panel') {
    return (
      <div className={s.panel} role="alert">
        <div className={s.panelTitle}>{name} stopped working</div>
        <div className={s.panelMsg}>{error.message || error.name}</div>
        <div className={s.actions}>
          <button type="button" className="login-btn-secondary" onClick={onRetry}>
            Try again
          </button>
          <CopyDetails text={text} />
        </div>
      </div>
    )
  }

  if (variant === 'modal') {
    return (
      <div className="modal-overlay">
        <div className={`modal-box ${s.modal}`} role="alertdialog" aria-labelledby="crash-modal-title">
          <div className="modal-header">
            <span id="crash-modal-title" className="modal-title">
              {name} hit a problem
            </span>
          </div>
          <div className="modal-body">
            <div className="settings-hint">Nothing was lost in the game. You can close this and keep playing.</div>
            <pre className={s.detail}>{error.message || error.name}</pre>
          </div>
          <div className="modal-footer">
            <CopyDetails text={text} />
            <button type="button" className="login-btn-secondary" onClick={onRetry}>
              Try again
            </button>
            {onClose && (
              <button type="button" className="login-btn" onClick={onClose}>
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={s.app} role="alert">
      <div className={s.appCard}>
        <div className="modal-title">Lantern hit a problem</div>
        <div className="settings-hint">Something on screen failed to draw. Reloading usually clears it.</div>
        <pre className={s.detail}>{error.message || error.name}</pre>
        <div className={s.actions}>
          <button type="button" className="login-btn" onClick={() => window.location.reload()}>
            Reload
          </button>
          <CopyDetails text={text} />
        </div>
      </div>
    </div>
  )
}
