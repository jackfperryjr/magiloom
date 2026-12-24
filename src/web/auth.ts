import { httpBase, authToken, setAuth } from './config'

// ── Magiloom account client (dormant infrastructure) ────────────────────────────
// Talks to the server's /auth/* endpoints (which only exist when the server has
// MAGILOOM_ACCOUNTS_ENABLED=1) to register / sign in / resolve the current account
// for the paid "watch mode" feature. Nothing in the UI calls this yet — it's the
// ready-to-wire half of the account layer. On success it persists the auth token
// via setAuthToken(), after which config.wsUrl() attaches it as ?auth= and the
// server keys this client to its account's cross-device session.

export type AccountTier = 'free' | 'paid'
export interface Account {
  id: string
  email: string
  tier: AccountTier
}

interface AuthOk {
  ok: true
  account: Account
  token: string
}
interface AuthErr {
  ok: false
  error: string
}
type AuthResult = AuthOk | AuthErr

async function post(path: string, body: unknown): Promise<AuthResult> {
  try {
    const res = await fetch(`${httpBase()}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = (await res.json().catch(() => null)) as AuthResult | null
    if (data && 'ok' in data) return data
    return { ok: false, error: `Request failed (${res.status}).` }
  } catch {
    return { ok: false, error: 'Could not reach the server.' }
  }
}

export async function register(email: string, password: string): Promise<AuthResult> {
  const r = await post('/auth/register', { email, password })
  if (r.ok) setAuth(r.token, r.account.id)
  return r
}

export async function login(email: string, password: string): Promise<AuthResult> {
  const r = await post('/auth/login', { email, password })
  if (r.ok) setAuth(r.token, r.account.id)
  return r
}

export function logout(): void {
  setAuth(null, null)
}

/** Ask the operator for an invite. The server answers the same whether it was filed
 *  or the email was already in, so success here only means "received". */
export async function requestInvite(email: string, note: string): Promise<{ ok: true } | AuthErr> {
  try {
    const res = await fetch(`${httpBase()}/auth/request-invite`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, note }),
    })
    const data = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null
    if (data?.ok) return { ok: true }
    return { ok: false, error: data?.error ?? `Request failed (${res.status}).` }
  } catch {
    return { ok: false, error: 'Could not reach the server.' }
  }
}

/** Whether the server only lets invited emails create an account. False when it
 *  can't be reached — the server still refuses an uninvited signup either way. */
let _inviteOnly: Promise<boolean> | null = null
export function signupInviteOnly(): Promise<boolean> {
  _inviteOnly ??= fetch(`${httpBase()}/auth/signup-status`)
    .then(r => (r.ok ? r.json() : {}) as Promise<{ inviteOnly?: boolean }>)
    .then(d => !!d.inviteOnly)
    .catch(() => {
      _inviteOnly = null
      return false
    })
  return _inviteOnly
}

export function isSignedIn(): boolean {
  return !!authToken()
}

/** Resolve the signed-in account, or null (invalid/expired token, or disabled). */
export async function currentAccount(): Promise<Account | null> {
  const t = authToken()
  if (!t) return null
  try {
    const res = await fetch(`${httpBase()}/auth/me`, { headers: { authorization: `Bearer ${t}` } })
    if (!res.ok) return null
    const data = (await res.json()) as { ok: boolean; account?: Account }
    return data.ok && data.account ? data.account : null
  } catch {
    return null
  }
}
