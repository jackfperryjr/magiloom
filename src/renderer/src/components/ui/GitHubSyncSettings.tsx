import { useEffect, useState } from 'react'
import { SettingRow, Toggle } from './settings/Field'
import { useFlash } from '../../hooks/useFlash'
import { profileSyncWorkflow, SYNC_SECRET_NAME, SYNC_WORKFLOW_PATH } from '../../lib/profileSyncWorkflow'

// Settings → Lich → GitHub sync. Opt-in (off by default): while on, a workflow in
// the user's own repo pushes profiles/*.yaml and its top-level .lic scripts to
// magiserver on every merge, those files overwrite what's here (scripts land in
// custom/), and LichFilesEditor shows them read-only. Web only —
// window.dr.profileSync is absent on the desktop, and `available` is false when not
// signed in to a Magiloom account (the token is minted per account).

function ago(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(ms).toLocaleDateString()
}

export function GitHubSyncSettings() {
  const api = window.dr.profileSync
  const [st, setSt] = useState<ProfileSyncStatus | null>(null)
  const [token, setToken] = useState('') // only right after minting; never persisted
  const [copied, flashCopied] = useFlash('', 2000)
  const [showSetup, setShowSetup] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!api) return
    void api
      .status()
      .then(setSt)
      .catch(e => setError(String(e)))
    return api.onChanged(setSt)
  }, [api])

  if (!api || !st) return null
  if (!st.available) {
    return (
      <SettingRow label="GitHub sync" hint="Sign in to a Magiloom account to sync your setup files from a GitHub repo." disabled>
        <Toggle checked={false} onChange={() => {}} disabled label="GitHub sync" />
      </SettingRow>
    )
  }

  const run = async (fn: () => Promise<unknown>) => {
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ''))
    }
  }
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      flashCopied(what)
    } catch {
      setError('Couldn’t copy — select the text and copy it by hand.')
    }
  }
  const mint = () =>
    run(async () => {
      const r = await api.rotateToken()
      setToken(r.token)
      setConfirmRotate(false)
      setShowSetup(true)
    })
  const workflow = profileSyncWorkflow(st.server)
  const last = st.lastSync

  return (
    <div className="gh-sync">
      <SettingRow
        label="GitHub sync"
        hint={
          <>
            Keep your <code>profiles/*-setup.yaml</code> files and your own <code>.lic</code> scripts in your own GitHub repo. Each push to
            it overwrites the matching files here, and while this is on they’re read-only in Lantern. Files that aren’t in the repo are left
            alone.
          </>
        }
      >
        <Toggle checked={st.enabled} label="GitHub sync" onChange={on => void run(() => api.setEnabled(on).then(setSt))} />
      </SettingRow>

      {st.enabled && (
        <div className="gh-sync-body">
          <div className="gh-sync-status">
            {last ? (
              <>
                Last sync {ago(last.at)}
                {last.repo ? (
                  <>
                    {' '}
                    from <code>{last.repo}</code>
                  </>
                ) : null}
                {last.commit ? (
                  <>
                    {' '}
                    @ <code>{last.commit.slice(0, 7)}</code>
                  </>
                ) : null}{' '}
                · {last.files.length} file{last.files.length === 1 ? '' : 's'}
              </>
            ) : (
              <>No pushes yet.</>
            )}
          </div>

          <div className="gh-sync-row">
            <span className="gh-sync-label">Sync token</span>
            {token ? (
              <span className="gh-sync-token">
                <code className="gh-sync-secret">{token}</code>
                <button className="lf-mini" onClick={() => void copy('token', token)}>
                  {copied === 'token' ? 'Copied' : 'Copy'}
                </button>
              </span>
            ) : st.hasToken ? (
              confirmRotate ? (
                <span className="gh-sync-token">
                  <span className="gh-sync-warn">The current token stops working.</span>
                  <button className="lf-mini lf-danger" onClick={() => void mint()}>
                    Replace
                  </button>
                  <button
                    className="lf-mini"
                    aria-label="Keep the current token"
                    data-tooltip="Keep the current token"
                    onClick={() => setConfirmRotate(false)}
                  >
                    ×
                  </button>
                </span>
              ) : (
                <span className="gh-sync-token">
                  <span className="gh-sync-dim">
                    …{st.tokenHint}
                    {st.tokenCreatedAt ? `, created ${new Date(st.tokenCreatedAt).toLocaleDateString()}` : ''}
                  </span>
                  <button className="lf-mini" onClick={() => setConfirmRotate(true)}>
                    New token
                  </button>
                </span>
              )
            ) : (
              <button className="login-btn-secondary" onClick={() => void mint()}>
                Generate token
              </button>
            )}
          </div>
          {token && (
            <div className="gh-sync-note">
              Copy it now — Lantern won’t show it again. Add it to your repo as the Actions secret <code>{SYNC_SECRET_NAME}</code>.
            </div>
          )}

          <button className="gh-sync-disclose" onClick={() => setShowSetup(v => !v)} aria-expanded={showSetup}>
            {showSetup ? '▾' : '▸'} Repo setup
          </button>
          {showSetup && (
            <div className="gh-sync-setup">
              <ol>
                <li>
                  In your repo, keep setup files in a top-level <code>profiles/</code> folder and your <code>.lic</code> scripts at the top
                  level. Scripts land in your <code>custom/</code> folder here.
                </li>
                <li>
                  Repo → Settings → Secrets and variables → Actions → <b>New repository secret</b>: name <code>{SYNC_SECRET_NAME}</code>,
                  value = the token above.
                </li>
                <li>
                  Add this file as <code>{SYNC_WORKFLOW_PATH}</code> and push it. It runs on every push to <code>main</code> that touches{' '}
                  <code>profiles/</code> or a top-level <code>.lic</code>, or by hand from the Actions tab. If your branch isn’t{' '}
                  <code>main</code>, change it in the file.
                </li>
              </ol>
              <div className="gh-sync-code-head">
                <code>{SYNC_WORKFLOW_PATH}</code>
                <button className="lf-mini" onClick={() => void copy('wf', workflow)}>
                  {copied === 'wf' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="gh-sync-code">{workflow}</pre>
            </div>
          )}
        </div>
      )}
      {error && <div className="lf-error">{error}</div>}
    </div>
  )
}
