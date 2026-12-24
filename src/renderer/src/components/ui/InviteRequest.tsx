import { useState } from 'react'

/**
 * Shown under the create-account form while signups are invite-only: says so, and
 * lets someone ask to be let in using the email they've typed above. Requests land
 * in the server's /admin page for the operator to approve or decline.
 */
export function InviteRequest({ email }: { email: string }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [website, setWebsite] = useState('') // honeypot: people never see or fill it
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sentTo, setSentTo] = useState('')

  const send = async () => {
    const api = window.dr.account?.requestInvite
    if (!api || busy) return
    if (!email.trim()) {
      setError('Enter your email above first.')
      return
    }
    setBusy(true)
    setError('')
    const r = website ? { ok: true as const } : await api(email.trim(), note.trim())
    setBusy(false)
    if (r.ok) setSentTo(email.trim())
    else setError(r.error)
  }

  if (sentTo) {
    return (
      <p className="login-hint login-hint-lead invite-request-done">
        Request sent. If it’s approved you’ll be able to create an account with <b>{sentTo}</b> — check back in a day or two.
      </p>
    )
  }

  return (
    <div className="invite-request">
      <p className="login-hint login-hint-lead">Lantern is invite-only right now — only invited emails can create an account.</p>
      {!open ? (
        <button className="login-btn-secondary" onClick={() => setOpen(true)}>
          Request an invite
        </button>
      ) : (
        <>
          <label className="login-label">
            A note (optional)
            <input
              className="login-input"
              maxLength={200}
              placeholder="Your character, or who sent you"
              value={note}
              onChange={e => setNote(e.target.value)}
              disabled={busy}
              onKeyDown={e => e.key === 'Enter' && send()}
            />
          </label>
          <input
            className="invite-request-hp"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            value={website}
            onChange={e => setWebsite(e.target.value)}
          />
          {error && <div className="login-error">{error}</div>}
          <button className="login-btn-secondary" onClick={send} disabled={busy}>
            {busy ? 'Sending…' : `Request an invite${email.trim() ? ` for ${email.trim()}` : ''}`}
          </button>
        </>
      )}
    </div>
  )
}
