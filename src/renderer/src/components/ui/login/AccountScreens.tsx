import { useState, useEffect } from 'react'
import { Tooltip } from '../Tooltip'
import { useInviteOnly } from '../../../hooks/useInviteOnly'
import { InviteRequest } from '../InviteRequest'
import { type SavedAccount } from './types'
import { Back } from './Shell'

// The account half of the login: saved DR accounts, the sign-in form, the
// Magiloom account (web), and connecting to a live session.

// ─── Screen 1: Saved accounts ─────────────────────────────────────────────────
export function SyncBadge({
  account,
  onSignIn,
  onSignOut,
}: {
  account: MagiloomAccount | null
  onSignIn: () => void
  onSignOut: () => void
}) {
  // Web only — desktop's preload has no `account` API (desktop stays local + free).
  if (!window.dr.account) return null
  return account ? (
    <button className="login-sync-badge" onClick={onSignOut}>
      <span className="login-sync-on">● Synced</span>
      <span className="login-sync-email">{account.email}</span>
      <span className="login-sync-action">Sign out</span>
    </button>
  ) : (
    <button className="login-btn-secondary" onClick={onSignIn}>
      ☁ Sign in to sync across devices
    </button>
  )
}

export function AccountListScreen({
  accounts,
  onSelect,
  onForget,
  onForgetAccount,
  onAddNew,
  onBack,
}: {
  accounts: SavedAccount[]
  onSelect: (a: SavedAccount) => void
  onForget: (name: string) => void
  onForgetAccount: (name: string) => void
  onAddNew: () => void
  onBack: () => void
}) {
  return (
    <>
      <div className="login-screen-title">Your accounts</div>
      <div className="login-accounts-list">
        {accounts.map(a => (
          // The row's own click target is a real button stretched under the content,
          // so the forget buttons can sit beside it rather than nested inside it.
          <div key={a.name} className="login-account-btn login-account-row">
            <button type="button" className="login-row-hit" aria-label={`Sign in to ${a.name}`} onClick={() => onSelect(a)} />
            <div className="login-account-info">
              <span className="login-account-name">{a.name}</span>
              {a.lastCharacter && <span className="login-account-last">Last: {a.lastCharacter}</span>}
            </div>
            <div className="login-account-actions">
              <Tooltip text="Forget saved password">
                <button type="button" className="login-account-forget" aria-label="Forget saved password" onClick={() => onForget(a.name)}>
                  🔑
                </button>
              </Tooltip>
              <Tooltip text="Remove account">
                <button type="button" className="login-account-forget" aria-label="Remove account" onClick={() => onForgetAccount(a.name)}>
                  ×
                </button>
              </Tooltip>
            </div>
            <span className="login-account-arrow" aria-hidden="true">
              ›
            </span>
          </div>
        ))}
      </div>
      <button className="login-btn-secondary" onClick={onAddNew}>
        + Add account
      </button>
      <Back onClick={onBack} />
    </>
  )
}

// ─── Screen 2: Credentials ────────────────────────────────────────────────────
// The landing screen. It shows only the last-used account (prefilled, with its
// saved password) — the full saved-account list is one click away under
// "Other accounts", which is also where accounts get added and forgotten.
export function CredentialsScreen({
  initialAccount,
  onSubmit,
  onBack,
  onOtherAccounts,
  error,
  loading,
  syncBadge,
}: {
  initialAccount: string
  onSubmit: (account: string, password: string) => void
  onBack?: () => void
  onOtherAccounts?: () => void
  error: string
  loading: boolean
  syncBadge?: React.ReactNode
}) {
  const [account, setAccount] = useState(initialAccount)
  const [password, setPassword] = useState('')
  const submit = () => {
    if (account && password) onSubmit(account, password)
  }

  // initialAccount arrives asynchronously on the landing screen (it's the saved
  // last-used account, read from settings after mount), so mirror it into the
  // field rather than only seeding useState.
  const [seededFrom, setSeededFrom] = useState(initialAccount)
  if (initialAccount !== seededFrom) {
    setSeededFrom(initialAccount)
    if (initialAccount) setAccount(initialAccount)
  }
  useEffect(() => {
    if (!initialAccount) return
    void window.dr.auth.getPassword(initialAccount).then(p => {
      if (p) setPassword(p)
    })
  }, [initialAccount])

  // No screen title here — the selected tab above the card body already says it.
  return (
    <>
      <div className="login-fields">
        <label className="login-label">
          Account name
          <input
            className="login-input"
            type="text"
            autoComplete="username"
            value={account}
            onChange={e => setAccount(e.target.value)}
            disabled={loading}
          />
        </label>
        <label className="login-label">
          Password
          <input
            className="login-input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            disabled={loading}
            onKeyDown={e => e.key === 'Enter' && submit()}
          />
        </label>
      </div>
      {error && <div className="login-error">{error}</div>}
      <button className="login-btn" onClick={submit} disabled={loading || !account || !password}>
        {loading ? 'Signing in…' : 'Sign in'}
      </button>
      {onOtherAccounts && (
        <button className="login-btn-secondary" onClick={onOtherAccounts}>
          Other accounts
        </button>
      )}
      {syncBadge}
      {onBack && <Back onClick={onBack} />}
    </>
  )
}

// ─── Magiloom account (web only) ──────────────────────────────────────────────
// A real Magiloom account (email + password), separate from the DragonRealms
// account. Signing in syncs your settings + Lich profiles/custom scripts across
// devices — so you can upload a setup.yaml on your computer and use it on your
// phone. (Intentionally says nothing about the paid tier yet.)
export function MagiloomAccountScreen({
  onDone,
  onBack,
}: {
  onDone: (account: MagiloomAccount) => void
  // Omitted when sign-in is mandatory (MAGILOOM_REQUIRE_ACCOUNT) — no way to skip past it.
  onBack?: () => void
}) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const inviteOnly = useInviteOnly(mode === 'signup')

  const submit = async () => {
    if (!email || !password || loading) return
    setLoading(true)
    setError('')
    const api = window.dr.account!
    const r = await (mode === 'signup' ? api.signUp(email, password) : api.signIn(email, password))
    setLoading(false)
    if (r.ok) onDone(r.account)
    else setError(r.error)
  }

  return (
    <>
      <div className="login-screen-title">{mode === 'signup' ? 'Create account' : 'Sign in to L4NT3RN'}</div>
      <p className="login-hint login-hint-lead">
        {onBack ? 'Sync your settings and Lich setups across your devices.' : 'Sign in or create a free account to continue.'}
      </p>
      <div className="login-fields">
        <label className="login-label">
          Email
          <input
            className="login-input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            disabled={loading}
          />
        </label>
        <label className="login-label">
          Password
          <input
            className="login-input"
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
            disabled={loading}
            onKeyDown={e => e.key === 'Enter' && submit()}
          />
        </label>
      </div>
      {mode === 'signup' && inviteOnly && <InviteRequest email={email} />}
      {error && <div className="login-error">{error}</div>}
      <button className="login-btn" onClick={submit} disabled={loading || !email || !password}>
        {loading ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
      </button>
      <button
        className="login-btn-secondary"
        onClick={() => {
          setError('')
          setMode(mode === 'signup' ? 'signin' : 'signup')
        }}
      >
        {mode === 'signup' ? 'Have an account? Sign in' : 'New here? Create an account'}
      </button>
      {onBack && <Back onClick={onBack} />}
    </>
  )
}

// ─── Connect to a live session (paid) ─────────────────────────────────────────
// Attach to another of the account's live sessions and play it from here — e.g.
// check on a character running on your desktop from your phone.
export function WatchSelectScreen({ onWatch, onBack }: { onWatch: (s: WatchSession) => void; onBack: () => void }) {
  const [sessions, setSessions] = useState<WatchSession[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    window.dr.account
      ?.sessions()
      .then(list => setSessions(list.filter(s => s.connected && !s.current)))
      .catch(() => setError('Could not load your running sessions.'))
  }, [])
  return (
    <>
      <div className="login-screen-title">Connect to a session</div>
      <p className="login-hint login-hint-lead">Pick up a character already running on your account and play it from here.</p>
      {sessions === null && !error && <p className="login-hint">Loading…</p>}
      {sessions && sessions.length === 0 && <p className="login-hint">No other sessions are running.</p>}
      <div className="login-accounts-list">
        {sessions?.map(s => (
          <button key={s.conn} className="login-account-btn" onClick={() => onWatch(s)}>
            <div className="login-account-info">
              <span className="login-account-name">{s.charName || 'Unknown character'}</span>
              <span className="login-account-last">● Live</span>
            </div>
            <span className="login-account-arrow">›</span>
          </button>
        ))}
      </div>
      {error && <div className="login-error">{error}</div>}
      <Back onClick={onBack} />
    </>
  )
}
