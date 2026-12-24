import { useCallback, useEffect, useState } from 'react'
import { SettingRow, Toggle } from './Field'

// Settings → Daily rewards (web only). Every day at the chosen time the server
// claims each ticked account's store reward, logs each of its characters in for the
// daily login reward, and — with "Take stock" on — runs LOOK IN MY PORTAL, INVENTORY
// LIST and VAULT STANDARD so the account inventory stays current, then quits.
//
// The schedule lives on magiserver (src/rewards-cron.ts), per Magiloom account, so it
// runs whether or not Lantern is open. Changes save as they're made, not with the
// modal's Save: they're the server's settings, not this window's.
//
// Desktop has no window.dr.rewards; the tab isn't offered there.

const GAME_LABEL: Record<string, string> = { DR: 'DragonRealms (Prime)', DRX: 'Platinum', DRF: 'The Fallen' }
const POLL_RUNNING_MS = 3000

/** Every half hour of the day, "HH:MM". */
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)

/** Epoch ms of HH:MM today in `tz` — so the picker can say what that is locally. */
function instantIn(hhmm: string, tz: string, now = Date.now()): number {
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number]
  const parts = (t: number): Record<string, number> =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
      })
        .formatToParts(t)
        .filter(p => p.type !== 'literal')
        .map(p => [p.type, Number(p.value)]),
    )
  const d = parts(now)
  let guess = Date.UTC(d.year!, d.month! - 1, d.day!, hh, mm)
  // Two passes settle the zone's offset (and its DST change, if today has one).
  for (let i = 0; i < 2; i++) {
    const p = parts(guess)
    guess -= Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - Date.UTC(d.year!, d.month! - 1, d.day!, hh, mm)
  }
  return guess
}

function clock(t: number, tz?: string): string {
  return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) })
}

function ago(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(ms).toLocaleDateString()
}

export function RewardsTab() {
  const api = window.dr.rewards
  const [view, setView] = useState<RewardsView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    if (!api) return
    api
      .get()
      .then(setView)
      .catch(e => setError(String(e).replace(/^Error:\s*/, '')))
  }, [api])
  useEffect(load, [load])

  // While a run is going, follow it.
  const active = !!view && (view.status.running || view.status.queued)
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(load, POLL_RUNNING_MS)
    return () => window.clearInterval(id)
  }, [active, load])

  if (!api) return null
  if (!view)
    return (
      <div className="settings-section">
        <div className="settings-section-label">Daily rewards</div>
        {error && <div className="lf-error">{error}</div>}
      </div>
    )

  const set = async (patch: Partial<RewardsConfig>) => {
    setError('')
    try {
      setView(await api.set(patch))
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ''))
    }
  }
  const runNow = async () => {
    setError('')
    setBusy(true)
    try {
      setView(await api.run())
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ''))
    } finally {
      setBusy(false)
    }
  }

  if (!view.available) {
    return (
      <div className="settings-section">
        <div className="settings-section-label">Daily rewards</div>
        <SettingRow label="Daily rewards" hint="This server doesn’t offer daily rewards." disabled>
          <Toggle checked={false} onChange={() => {}} disabled label="Daily rewards" />
        </SettingRow>
      </div>
    )
  }

  const { config: cfg, status: st, saved, tz } = view
  const ticked = new Set(cfg.accounts)
  const localAt = instantIn(cfg.at, tz)
  const sameZone = clock(localAt) === clock(localAt, tz)
  const toggleAccount = (name: string, on: boolean) => {
    const next = new Set(ticked)
    if (on) next.add(name.toLowerCase())
    else next.delete(name.toLowerCase())
    void set({ accounts: [...next] })
  }

  return (
    <>
      <div className="settings-section">
        <div className="settings-section-label">Daily rewards</div>
        <SettingRow
          label="Claim daily rewards"
          hint={
            <>
              Every day, Lantern’s server claims each ticked account’s subscription reward and logs each of its characters in for the daily
              login reward. A character you’re playing through Lantern at the time is left alone. Runs whether or not Lantern is open.
            </>
          }
        >
          <Toggle
            checked={cfg.enabled}
            label="Claim daily rewards"
            onChange={on =>
              void set(
                on && !cfg.accounts.length
                  ? // First switch-on: start with every account that can run.
                    { enabled: true, accounts: saved.map(a => a.toLowerCase()) }
                  : { enabled: on },
              )
            }
          />
        </SettingRow>
        <SettingRow
          label="Time"
          hint={
            <>
              Central time{sameZone ? '' : <> — {clock(localAt)} where you are</>}. Server updates install at 2:00 AM Central, so a time
              just after that may start a few minutes late.
            </>
          }
          disabled={!cfg.enabled}
        >
          <select className="settings-input" value={cfg.at} disabled={!cfg.enabled} onChange={e => void set({ at: e.target.value })}>
            {TIMES.map(t => (
              <option key={t} value={t}>
                {clock(instantIn(t, tz), tz)}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow label="Game" disabled={!cfg.enabled}>
          <select className="settings-input" value={cfg.game} disabled={!cfg.enabled} onChange={e => void set({ game: e.target.value })}>
            {view.games.map(g => (
              <option key={g} value={g}>
                {GAME_LABEL[g] ?? g}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow
          label="Take stock of inventory"
          hint={
            <>
              While each character is logged in, also run <code>look in my portal</code>, <code>inventory list</code> and{' '}
              <code>vault standard</code>, so the account inventory is never more than a day old. Adds about 10 seconds a character. Vault
              reports are free for Premium accounts and cost an urchin runner otherwise.
            </>
          }
          disabled={!cfg.enabled}
        >
          <Toggle
            checked={cfg.inventory}
            disabled={!cfg.enabled}
            label="Take stock of inventory"
            onChange={on => void set({ inventory: on })}
          />
        </SettingRow>
      </div>

      <div className="settings-section">
        <div className="settings-section-label">Accounts</div>
        {saved.length === 0 && (
          <div className="rw-note">
            No accounts can run yet. Sign in to an account once in Lantern and it appears here: the server logs in with the password saved
            when you signed in.
          </div>
        )}
        {saved.map(name => (
          <SettingRow key={name} label={name} disabled={!cfg.enabled}>
            <Toggle
              checked={ticked.has(name.toLowerCase())}
              disabled={!cfg.enabled}
              label={`Include ${name}`}
              onChange={on => toggleAccount(name, on)}
            />
          </SettingRow>
        ))}
      </div>

      <div className="settings-section">
        <div className="settings-section-label">Last run</div>
        <div className="rw-status">
          <div className="rw-status-row">
            <span>
              {st.running ? (
                <>Running{st.progress ? <> · {st.progress}</> : '…'}</>
              ) : st.queued ? (
                'Waiting for another run to finish…'
              ) : st.lastFinishedAt ? (
                <>
                  Finished {ago(st.lastFinishedAt)}
                  {st.lastResult && st.lastResult !== 'ok' ? (
                    <>
                      {' '}
                      · <span className="rw-bad">{st.lastResult === 'partial' ? 'some problems' : 'failed'}</span>
                    </>
                  ) : null}
                </>
              ) : (
                'Hasn’t run yet.'
              )}
              {cfg.enabled && st.nextRun && !st.running && !st.queued && (
                <> · next {new Date(st.nextRun).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</>
              )}
            </span>
            <button
              className="login-btn-secondary"
              disabled={busy || st.running || st.queued || !cfg.accounts.length}
              onClick={() => void runNow()}
            >
              {st.running ? 'Running…' : 'Run now'}
            </button>
          </div>
          {st.lastError && !st.running && <div className="rw-bad rw-err">{st.lastError}</div>}
          {st.accounts.map(a => (
            <div key={a.account} className="rw-account">
              <div className="rw-account-head">
                <b>{a.account}</b>
                <span className={a.store.ok ? 'rw-dim' : 'rw-bad'}>
                  {a.store.ok ? (
                    <>
                      {a.store.message}
                      {a.store.balance ? <> · {a.store.balance}</> : null}
                    </>
                  ) : (
                    a.store.message
                  )}
                </span>
              </div>
              {a.error && <div className="rw-bad rw-err">{a.error}</div>}
              <table className="rw-chars">
                <tbody>
                  {a.characters.map(c => (
                    <tr key={c.name}>
                      <td className="rw-name">{c.name}</td>
                      <td className={c.status === 'error' ? 'rw-bad' : c.status === 'skipped' ? 'rw-dim' : ''}>
                        {c.status === 'error' ? c.error : c.reward}
                        {c.notes?.length ? <span className="rw-dim"> · {c.notes.join(' · ')}</span> : null}
                      </td>
                      <td className="rw-count">
                        {c.status === 'ok' && (c.inv != null || c.vault != null) ? (
                          <>
                            {c.inv != null ? `${c.inv} carried` : ''}
                            {c.inv != null && c.vault != null ? ' · ' : ''}
                            {c.vault != null ? `${c.vault} in vault` : ''}
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>
      {error && <div className="lf-error">{error}</div>}
    </>
  )
}
