import { useState, useEffect } from 'react'
import { Tooltip } from '../Tooltip'
import { loginProgress, STALL_MS } from '../../../lib/loginProgress'
import { GAMES, type GameCode, INSTANCE_LABELS, type LoginPath, type SGECharacter, type SGEInstance, gamePrefix } from './types'
import { Back } from './Shell'

// The game half of the login: beacons, server and game choice, the character
// list, and the connecting screen.

function GameSelect({ game, onSelect }: { game: GameCode; onSelect: (g: GameCode) => void }) {
  return (
    <div className="login-games">
      {GAMES.map(g => {
        const btn = (
          <button
            key={g.code}
            className="login-game-btn"
            aria-disabled={!g.ready}
            aria-pressed={game === g.code}
            onClick={() => g.ready && onSelect(g.code)}
          >
            <span className="login-game-glyph">{g.glyph}</span>
            <span className="login-game-name">{g.name}</span>
          </button>
        )
        return g.ready ? (
          btn
        ) : (
          <Tooltip key={g.code} text="GemStone IV support is coming later">
            {btn}
          </Tooltip>
        )
      })}
    </div>
  )
}

// ─── Beacons: one-click login routes ──────────────────────────────────────────
// A beacon is a whole path back into the game — account → game → server →
// character → Lich — recorded automatically the last time you walked it. One
// click replays it: re-auth with the saved password, pick the server, pick the
// character, connect.
export function BeaconsScreen({
  beacons,
  onRun,
  onForget,
  error,
  loading,
}: {
  beacons: LoginPath[]
  onRun: (b: LoginPath) => void
  onForget: (id: string) => void
  error: string
  loading: boolean
}) {
  return (
    <>
      {beacons.length === 0 && (
        <p className="login-hint">
          Sign in once and L4NT3RN lights a beacon on the way — account, server, character and Lich. After that, one click follows it
          straight back into the game.
        </p>
      )}
      <div className="login-accounts-list">
        {beacons.map(b => (
          <div key={b.id} className="login-account-btn login-beacon-btn login-account-row" data-inst={b.instance}>
            <button
              type="button"
              className="login-row-hit"
              aria-label={`Enter the game as ${b.charName}`}
              onClick={() => !loading && onRun(b)}
              disabled={loading}
            />
            <span className="login-instance-dot" />
            <div className="login-account-info">
              <span className="login-account-name">{b.charName}</span>
              <span className="login-beacon-path">
                {b.account} · {b.game} · {b.instanceName}
                {b.lich ? ' · Lich' : ''}
              </span>
            </div>
            <div className="login-account-actions">
              <Tooltip text="Forget this beacon">
                <button type="button" className="login-account-forget" aria-label="Forget this beacon" onClick={() => onForget(b.id)}>
                  ×
                </button>
              </Tooltip>
            </div>
          </div>
        ))}
      </div>
      {error && <div className="login-error">{error}</div>}
    </>
  )
}

// ─── Screen 3: Instance selection ─────────────────────────────────────────────

export function InstanceSelectScreen({
  instances,
  onSelect,
  onBack,
  error,
  loading,
  game,
  onGame,
}: {
  instances: SGEInstance[]
  onSelect: (inst: SGEInstance) => void
  onBack: () => void
  error: string
  loading: boolean
  game: GameCode
  onGame: (g: GameCode) => void
}) {
  const shown = instances.filter(i => i.code.startsWith(gamePrefix(game)))

  return (
    <>
      <div className="login-screen-title">Choose game &amp; server</div>
      <GameSelect game={game} onSelect={onGame} />
      {shown.length === 0 && <p className="login-hint">No {game === 'GS4' ? 'GemStone IV' : 'DragonRealms'} servers on this account.</p>}
      <div className="login-accounts-list">
        {shown.map(inst => (
          <button
            key={inst.code}
            className="login-account-btn login-instance-btn"
            data-inst={inst.code}
            onClick={() => !loading && onSelect(inst)}
            disabled={loading}
          >
            <span className="login-instance-dot" />
            <div className="login-account-info">
              <span className="login-account-name">{INSTANCE_LABELS[inst.code] ?? inst.name}</span>
            </div>
            <span className="login-instance-code">{inst.code}</span>
            <span className="login-account-arrow">›</span>
          </button>
        ))}
      </div>
      {error && <div className="login-error">{error}</div>}
      <Back onClick={onBack} />
    </>
  )
}

// ─── Connect-with-Lich toggle ─────────────────────────────────────────────────
// Decides, per login, whether this session routes through Lich (scripts +
// automation) or connects directly. Applies to both the desktop app and the
// web/PWA client — the backend launches or skips Lich based on this flag.
function LichToggle({ on, available, onChange }: { on: boolean; available: boolean; onChange: (on: boolean) => void }) {
  // Drive the subtitle off the ACTUAL toggle state, not the (possibly stale) detection
  // snapshot: when the toggle is on the session connects through Lich, so never claim a
  // "direct connection" here. The "not detected" hint is only useful when Lich is off
  // AND unavailable — a nudge that turning it on won't do anything.
  const sub = on ? 'Lich enabled' : available ? 'Direct connection' : 'Direct connection — no Lich detected'
  return (
    <label className="login-lich-toggle">
      <div className="login-lich-text">
        <span className="login-lich-title">Connect with Lich</span>
        <span className="login-lich-sub">{sub}</span>
      </div>
      <input type="checkbox" className="broadcast-switch" checked={on} onChange={e => onChange(e.target.checked)} />
    </label>
  )
}

// ─── Screen 4: Character select ───────────────────────────────────────────────
export function CharacterSelectScreen({
  characters,
  lastCharId,
  onSelect,
  onCreate,
  onBack,
  error,
  loading,
  useLich,
  lichAvailable,
  onToggleLich,
}: {
  characters: SGECharacter[]
  lastCharId?: string
  onSelect: (c: SGECharacter) => void
  /** Omitted where the character generator isn't available (web). */
  onCreate?: () => void
  onBack: () => void
  error: string
  loading: boolean
  useLich: boolean
  lichAvailable: boolean
  onToggleLich: (on: boolean) => void
}) {
  return (
    <>
      <div className="login-screen-title">Choose character</div>
      <div className="login-accounts-list">
        {characters.map(c => (
          <button key={c.id} className="login-account-btn" onClick={() => !loading && onSelect(c)} disabled={loading}>
            <div className="login-account-info">
              <span className="login-account-name">{c.name}</span>
              {c.id === lastCharId && <span className="login-account-last">Last played</span>}
            </div>
            <span className="login-account-arrow">›</span>
          </button>
        ))}
        {onCreate ? (
          <button className="login-account-btn login-account-new" onClick={onCreate} disabled={loading}>
            <div className="login-account-info">
              <span className="login-account-name">+ New character</span>
            </div>
            <span className="login-account-arrow">›</span>
          </button>
        ) : (
          // No character generator on this host (`window.dr.chargen` is missing), so
          // the slot stays visible but inert — aria-disabled, since a disabled
          // <button> would swallow the hover events the tooltip needs.
          <Tooltip text="Character creation isn't available here">
            <button className="login-account-btn login-account-new" aria-disabled="true">
              <div className="login-account-info">
                <span className="login-account-name">+ New character</span>
              </div>
              <span className="login-account-arrow">›</span>
            </button>
          </Tooltip>
        )}
      </div>
      <LichToggle on={useLich} available={lichAvailable} onChange={onToggleLich} />
      {error && <div className="login-error">{error}</div>}
      <Back onClick={onBack} />
    </>
  )
}

// ─── Screen 5: Connecting ─────────────────────────────────────────────────────
// The log never appears on this card — not on a stall, not on a failure. The
// lines still come in (they're what the progress bar is read from) but the
// player gets a bar, a stage label, and the error text if it comes to that; the
// raw log is for the dev tools.
export function ConnectingScreen({
  characterName,
  logLines,
  error,
  onBack,
}: {
  characterName: string
  logLines: string[]
  error: string
  onBack: () => void
}) {
  const { stage, label, value } = loginProgress(logLines)
  const [stalled, setStalled] = useState(false)

  // Restart the stall clock on every stage change, so the log surfaces only when
  // progress has actually stopped — not merely because a login was slow overall.
  const [stallStage, setStallStage] = useState(stage)
  if (stage !== stallStage) {
    setStallStage(stage)
    setStalled(false)
  }
  useEffect(() => {
    const timer = window.setTimeout(() => setStalled(true), STALL_MS)
    return () => window.clearTimeout(timer)
  }, [stage])

  return (
    <>
      <div className="login-screen-title">{error ? 'Connection failed' : `Entering as ${characterName}…`}</div>
      {!error && (
        <div
          className="login-progress"
          role="progressbar"
          aria-label="Login progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(value * 100)}
        >
          <div className="login-progress-fill" style={{ width: `${value * 100}%` }} />
        </div>
      )}
      {!error && <p className="login-hint">{stalled ? `${label.replace(/…$/, '')} — still working` : label}</p>}
      {error && <div className="login-error">{error}</div>}
      {error && <Back onClick={onBack} />}
    </>
  )
}
