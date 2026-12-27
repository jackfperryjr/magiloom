import { useEffect, useState } from 'react'

/** Whether account creation is invite-only, asked of the server once the form is in
 *  sign-up mode. Web only; false where there's no account API. */
export function useInviteOnly(signingUp: boolean): boolean {
  const [inviteOnly, setInviteOnly] = useState(false)
  useEffect(() => {
    if (!signingUp) return
    let live = true
    void window.dr.account?.inviteOnly?.().then(v => {
      if (live) setInviteOnly(v)
    })
    return () => {
      live = false
    }
  }, [signingUp])
  return inviteOnly
}
